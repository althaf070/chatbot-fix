import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  InternalServerErrorException
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateContactDto } from './dto/create-contact.dto';
import { UpdateContactDto } from './dto/update-contact.dto';
import * as XLSX from 'xlsx';
import { ContactImportStatus } from '@prisma/client';
import { ImportGateway } from './contact.gateway';
import PQueue from 'p-queue';

@Injectable()
export class ContactsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly importGateway: ImportGateway
  ) {}

  async create(createContactDto: CreateContactDto) {
    try {
      let phoneNumber = createContactDto.phoneNumber;
      if (phoneNumber) {
        phoneNumber = phoneNumber.replace(/\D/g, '');
        if (phoneNumber.startsWith('0')) {
          phoneNumber = '91' + phoneNumber.slice(1);
        }
        if (phoneNumber.length === 10) {
          phoneNumber = '91' + phoneNumber;
        }
      }
      return await this.prisma.contact.create({
        data: {
          ...createContactDto,
          phoneNumber
        }
      });
    } catch (error) {
      if (error.code === 'P2002') {
        throw new ConflictException(
          'Contact with this phone number already exists'
        );
      }
      throw new BadRequestException(error.message);
    }
  }

  async findAll(
    search?: string,
    labelIds?: string[],
    page: number = 1,
    limit: number = 20
  ) {
    const skip = (page - 1) * limit;

    const where: any = {};

    if (search) {
      where.OR = [
        {
          name: {
            contains: search,
            mode: 'insensitive' as const,
          },
        },
        {
          email: {
            contains: search,
            mode: 'insensitive' as const,
          },
        },
        {
          phoneNumber: {
            contains: search,
            mode: 'insensitive' as const,
          },
        },
      ];
    }

    if (labelIds && labelIds.length > 0) {
      where.ContactLabels = {
        some: {
          labelId: {
            in: labelIds,
          },
        },
      };
    }

    const [contacts, total] = await this.prisma.$transaction([
      this.prisma.contact.findMany({
        where,
        orderBy: { name: 'asc' },
        include: {
          ContactLabels: {
            select: { label: true },
          },
        },
        skip,
        take: limit,
      }),
      this.prisma.contact.count({ where }),
    ]);

    const totalPages = Math.ceil(total / limit);

    return {
      data: contacts.map((contact) => ({
        ...contact,
        labels: contact.ContactLabels?.map((cl) => cl.label) || [],
      })),
      meta: {
        total,
        page,
        limit,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    };
  }

  async findOne(id: string) {
    const contact = await this.prisma.contact.findUnique({ where: { id } });
    if (!contact) {
      throw new NotFoundException(`Contact with id ${id} not found`);
    }
    return contact;
  }

  async update(id: string, updateContactDto: UpdateContactDto) {
    try {
      const contact = await this.prisma.contact.findUnique({ where: { id } });
      if (!contact) {
        throw new NotFoundException(`Contact with id ${id} not found`);
      }
      return await this.prisma.contact.update({
        where: { id },
        data: updateContactDto
      });
    } catch (error) {
      if (error.code === 'P2002') {
        throw new ConflictException(
          'Contact with this phone number already exists'
        );
      }
      throw new BadRequestException(error.message);
    }
  }

  async remove(id: string) {
    const contact = await this.prisma.contact.findUnique({ where: { id } });
    if (!contact) {
      throw new NotFoundException(`Contact with id ${id} not found`);
    }
    await this.prisma.contact.delete({ where: { id } });
    return { message: 'Contact deleted successfully' };
  }

  async addLabel(contactId: string, labelId: string) {
    const [contact, label] = await Promise.all([
      this.prisma.contact.findUnique({ where: { id: contactId } }),
      this.prisma.label.findUnique({ where: { id: labelId } })
    ]);

    if (!contact)
      throw new NotFoundException(`Contact with id ${contactId} not found`);
    if (!label)
      throw new NotFoundException(`Label with id ${labelId} not found`);

    const exists = await this.prisma.contactLabel.findUnique({
      where: { contactId_labelId: { contactId, labelId } }
    });
    if (exists)
      throw new ConflictException('Label already assigned to this contact');

    return this.prisma.contactLabel.create({
      data: { contactId, labelId }
    });
  }

  async removeLabel(contactId: string, labelId: string) {
    const contactLabel = await this.prisma.contactLabel.findUnique({
      where: { contactId_labelId: { contactId, labelId } },
      include: { contact: true, label: true }
    });

    if (!contactLabel?.contact)
      throw new NotFoundException(`Contact with id ${contactId} not found`);
    if (!contactLabel?.label)
      throw new NotFoundException(`Label with id ${labelId} not found`);

    await this.prisma.contactLabel.delete({
      where: { contactId_labelId: { contactId, labelId } }
    });

    return { message: 'Label removed from contact successfully' };
  }

  async importFromSheet(
    campaignId: string,
    file: Express.Multer.File,
    countryCode?: number, 
    labelIds?: string
  ) {
    if (!file) throw new BadRequestException("No file uploaded");
  
    const workbook = XLSX.read(file.buffer, { type: "buffer" });
    const sheetName = workbook.SheetNames[0];
    const rows: any[] = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
      header: 1,
      raw: false,
    });
  
    if (!rows.length) throw new BadRequestException("The uploaded file is empty");
  
    const headers = rows[0].map((h: any) => String(h).toLowerCase().trim());
    const nameIndex = headers.findIndex((h: string) =>
      ["name", "contact name", "full name"].includes(h)
    );
    const phoneIndex = headers.findIndex((h: string) =>
      ["phone", "phone number", "mobile"].includes(h)
    );
    const emailIndex = headers.findIndex((h: string) =>
      ["email", "email address"].includes(h)
    );
    const countryCodeIndex = headers.findIndex((h: string) =>
      ["countrycode", "country code"].includes(h)
    );
  
    if (phoneIndex === -1) {
      throw new BadRequestException("Phone column not found in the sheet");
    }
  
    const dataRows = rows.slice(1).filter((row: any) =>
      row.some((cell: any) => cell != null)
    );
  
    if (!dataRows.length)
      throw new BadRequestException("No valid data rows found in the sheet");
  
    let labelIdArray: string[] = [];
    if (labelIds) {
      labelIdArray = labelIds
        .split(",")
        .map((id) => id.trim())
        .filter((id) => !!id);
    }
  
    // Accepts a raw phone and a country code (as string or number)
    function formatPhoneNumber(raw: any, countryCodeValue?: string | number): string {
      if (!raw) return "Unknown Number";
    
      let phone = String(raw).replace(/\D/g, ""); // keep only digits
      phone = phone.replace(/^0+/, ""); // remove leading zeros
    
      // Use provided countryCodeValue if present, else default to "91"
      let prefix = countryCodeValue
        ? String(countryCodeValue).replace(/\D/g, "")
        : "";
      // Force prefix
      if (prefix && !phone.startsWith(prefix)) {
        phone = prefix + phone;
      }
      return phone.length >= 10 ? phone : "Unknown Number";
    }
    
  
    function formatName(raw: any, phoneNumber: string): string {
      if (raw == null) return `Unknown ${phoneNumber}`;
  
      let name = String(raw).trim();
      if (!name) return `Unknown ${phoneNumber}`;
  
      // collapse multiple spaces → single
      name = name.replace(/\s+/g, " ");
      return name;
    }
  
    const importRecord = await this.prisma.contactImport.create({
      data: {
        campaignId,
        totalRows: dataRows.length,
        status: ContactImportStatus.PENDING,
      },
    });
  
    let successCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    const newContactIds: string[] = [];
    const skippedContactIds: string[] = [];
    const errors: any[] = [];
    const MAX_ERRORS = 100;
    let lastUpdate = 0;
    const UPDATE_INTERVAL = 5000;
    const BATCH_SIZE = 100;
    const queue = new PQueue({ concurrency: 10 });
  
    await this.prisma.contactImport.update({
      where: { id: importRecord.id },
      data: { status: ContactImportStatus.PROCESSING },
    });
  
    if (this.importGateway) {
      this.importGateway.sendProgress(importRecord.id, {
        status: ContactImportStatus.PROCESSING,
        current: 0,
        total: dataRows.length,
        successCount,
        skippedCount,
        failedCount,
        errors,
      });
    }
  
    try {
      const processBatch = async (batch: any[], startIndex: number) => {
        const batchPromises = batch.map(async (row, batchIndex) => {
          try {
            const phone = row[phoneIndex];
            if (!phone) {
              failedCount++;
              if (errors.length < MAX_ERRORS) {
                errors.push({
                  row: startIndex + batchIndex + 2,
                  reason: "Missing phone",
                });
              }
              return;
            }
  
            let rowCountryCode: string | number | undefined = undefined;
            if (countryCodeIndex !== -1 && row[countryCodeIndex]) {
              rowCountryCode = row[countryCodeIndex];
            } else if (countryCode) {
              rowCountryCode = countryCode;
            }
            const phoneNumber = formatPhoneNumber(phone, rowCountryCode);
  
            if (!phoneNumber || phoneNumber === "Unknown Number") {
              failedCount++;
              if (errors.length < MAX_ERRORS) {
                errors.push({
                  row: startIndex + batchIndex + 2,
                  reason: "Invalid phone after formatting",
                });
              }
              return;
            }
  
            const rawName = nameIndex !== -1 ? row[nameIndex] : null;
            const name = formatName(rawName, phoneNumber);
  
            const email =
              emailIndex !== -1 && row[emailIndex]
                ? String(row[emailIndex]).trim()
                : null;
  
            const exists = await this.prisma.contact.findUnique({
              where: { phoneNumber },
              select: { id: true },
            });
  
            if (exists) {
              skippedCount++;
              skippedContactIds.push(exists.id);
  
              if (labelIdArray.length > 0) {
                await Promise.all(
                  labelIdArray.map(async (labelId) => {
                    try {
                      await this.prisma.contactLabel.upsert({
                        where: {
                          contactId_labelId: { contactId: exists.id, labelId },
                        },
                        update: {},
                        create: { contactId: exists.id, labelId },
                      });
                    } catch (e) {
                      console.error(
                        `Error assigning label ${labelId} to existing contact ${exists.id}:`,
                        e
                      );
                    }
                  })
                );
              }
  
              return;
            }
  
            const newContact = await this.prisma.contact.create({
              data: {
                name,
                email,
                phoneNumber,
              },
              select: { id: true },
            });
  
            newContactIds.push(newContact.id);
            successCount++;
  
            if (labelIdArray.length > 0) {
              await Promise.all(
                labelIdArray.map(async (labelId) => {
                  try {
                    await this.prisma.contactLabel.create({
                      data: { contactId: newContact.id, labelId },
                    });
                  } catch (e) {
                    console.error(
                      `Error assigning label ${labelId} to new contact ${newContact.id}:`,
                      e
                    );
                  }
                })
              );
            }
          } catch (rowErr) {
            failedCount++;
            if (errors.length < MAX_ERRORS) {
              errors.push({
                row: startIndex + batchIndex + 2,
                reason:
                  rowErr instanceof Error
                    ? rowErr.message
                    : "Unknown error",
              });
            }
            console.error(
              `Error processing row ${startIndex + batchIndex + 2}:`,
              rowErr
            );
          }
        });
  
        await Promise.all(batchPromises);
      };
  
      for (let i = 0; i < dataRows.length; i += BATCH_SIZE) {
        const batch = dataRows.slice(i, i + BATCH_SIZE);
        await queue.add(() => processBatch(batch, i));
  
        const now = Date.now();
        if (
          this.importGateway &&
          (now - lastUpdate >= UPDATE_INTERVAL ||
            i + batch.length >= dataRows.length)
        ) {
          this.importGateway.sendProgress(importRecord.id, {
            status: ContactImportStatus.PROCESSING,
            current: Math.min(i + batch.length, dataRows.length),
            total: dataRows.length,
            successCount,
            skippedCount,
            failedCount,
            errors,
          });
          lastUpdate = now;
        }
      }
  
      const finalStatus =
        failedCount > 0 || skippedCount > 0
          ? ContactImportStatus.PARTIAL_SUCCESS
          : ContactImportStatus.COMPLETED;
  
      await this.prisma.contactImport.update({
        where: { id: importRecord.id },
        data: {
          status: finalStatus,
          successCount,
          skippedCount,
          failedCount,
          newContactIds,
          skippedContactIds,
          errors,
        },
      });
  
      if (this.importGateway) {
        this.importGateway.sendProgress(importRecord.id, {
          status: finalStatus,
          current: dataRows.length,
          total: dataRows.length,
          successCount,
          skippedCount,
          failedCount,
          errors,
        });
      }
  
      return {
        message: `Import finished with ${successCount} success, ${skippedCount} skipped, ${failedCount} failed.`,
        stats: { successCount, skippedCount, failedCount },
        count: successCount,
        contactIds: [...newContactIds, ...skippedContactIds],
      };
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Import failed unexpectedly";
      await this.prisma.contactImport.update({
        where: { id: importRecord.id },
        data: {
          status: ContactImportStatus.FAILED,
          errors: [{ reason: errorMessage }],
        },
      });
  
      if (this.importGateway) {
        this.importGateway.sendProgress(importRecord.id, {
          status: ContactImportStatus.FAILED,
          current: dataRows.length,
          total: dataRows.length,
          successCount,
          skippedCount,
          failedCount,
          errors: [{ reason: errorMessage }],
        });
      }
  
      throw new InternalServerErrorException(
        "Import failed. Please check logs."
      );
    }
  }
  
  async getLatestImportedContacts(campaignId: string) {
    const campaign = await this.prisma.campaign.findUnique({ where: { id: campaignId } });
    if (!campaign) {
      throw new NotFoundException("No campaign found with this id");
    }

    const latestImport = await this.prisma.contactImport.findFirst({
      where: { campaignId },
      orderBy: { createdAt: 'desc' },
      select: { newContactIds: true, skippedContactIds: true },
    });

    if (!latestImport) {
      return [];
    }

    const allIds = [
      ...(Array.isArray(latestImport.newContactIds) ? latestImport.newContactIds.filter((id): id is string => typeof id === 'string') : []),
      ...(Array.isArray(latestImport.skippedContactIds) ? latestImport.skippedContactIds.filter((id): id is string => typeof id === 'string') : []),
    ];

    if (allIds.length === 0) {
      return [];
    }

    const contacts = await this.prisma.contact.findMany({
      where: { id: { in: allIds } },
      select: {
        id: true,
        name: true,
      },
    });

    return contacts;
  }
}