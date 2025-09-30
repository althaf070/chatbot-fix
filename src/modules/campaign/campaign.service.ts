import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException
} from '@nestjs/common';

import { CreateCampaignDto } from './dto/create-campaign.dto';
import { UpdateCampaignDto } from './dto/update-campaign.dto';
import { PrismaService } from 'src/prisma/prisma.service';
import { CampaignStatus } from '@prisma/client';

@Injectable()
export class CampaignService {
  private readonly logger = new Logger(CampaignService.name);

  constructor(private readonly prisma: PrismaService) {}

  async create(createCampaignDto: CreateCampaignDto, userId: string) {
    this.logger.log(`Creating campaign: ${createCampaignDto.name}`);
    this.logger.log(`userid: ${userId}`);
    // possible i shoud remove
    const templateName = await this.prisma.template.findUnique({
      where: { name: createCampaignDto.templateName }
    });
    // if(!templateName) {
    //   throw new NotFoundException("No template found with this name in database..Please Choose another one")
    // }
    try {
      // Determine initial status based on whether campaign is scheduled
      const status = createCampaignDto.scheduledAt 
        ? CampaignStatus.SCHEDULED 
        : CampaignStatus.DRAFT;

      const campaign = await this.prisma.campaign.create({
        data: {
          name: createCampaignDto.name,
          description: createCampaignDto.description,
          templateName: createCampaignDto.templateName,
          scheduledAt: createCampaignDto.scheduledAt ? new Date(createCampaignDto.scheduledAt) : null,
          createdById: userId,
          status
        }
      });

      return campaign;
    } catch (error) {
      this.logger.error('Error creating campaign', error.stack);
      throw new BadRequestException(
        error?.message ?? 'Could not create campaign'
      );
    }
  }
  async addContacts(campaignId: string, contactIds: string[]) {
    this.logger.log(
      `Adding ${contactIds.length} contacts to campaign: ${campaignId}`
    );

    if (!contactIds.length) {
      throw new BadRequestException('No contact IDs provided');
    }

    try {
      const [campaign, existingContacts] = await this.prisma.$transaction([
        this.prisma.campaign.findUnique({
          where: { id: campaignId },
          select: { id: true, status: true }
        }),
        this.prisma.contact.findMany({
          where: { id: { in: contactIds } },
          select: { id: true }
        })
      ]);

      if (!campaign) {
        this.logger.warn(`Campaign not found: ${campaignId}`);
        throw new NotFoundException('Campaign not found');
      }

      const foundContactIds = new Set(existingContacts.map((c) => c.id));
      const missingContacts = contactIds.filter(
        (id) => !foundContactIds.has(id)
      );

      if (missingContacts.length) {
        this.logger.warn(`Missing contacts: ${missingContacts.join(', ')}`);
        throw new BadRequestException('Some contacts not found');
      }

      const createResult = await this.prisma.campaignRecipient.createMany({
        data: contactIds.map((contactId) => ({
          campaignId,
          contactId,
          status: 'READY_TO_SEND'
        })),
        skipDuplicates: true
      });

      // Only update status if campaign is in DRAFT state
      if (createResult.count > 0 && campaign.status === CampaignStatus.DRAFT) {
        await this.prisma.campaign.update({
          where: { id: campaignId },
          data: { status: 'READY_TO_SEND' }
        });
      }

      const message = `Added ${createResult.count} contacts to campaign`;
      this.logger.log(message);
      return { message };
    } catch (error) {
      this.logger.error('Error adding contacts to campaign', error.stack);
      throw new BadRequestException(
        error.message ?? 'Could not add contacts to campaign'
      );
    }
  }

  async getRecipients(
    campaignId: string,
    page: number = 1,
    limit: number = 20
  ) {
    page = Math.max(1, Number(page) || 1);
    limit = Math.max(1, Number(limit) || 20);
    const skip = (page - 1) * limit;

    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { id: true }
    });

    if (!campaign) {
      throw new NotFoundException('Campaign not found');
    }

    const total = await this.prisma.campaignRecipient.count({
      where: { campaignId }
    });

    const recipients = await this.prisma.campaignRecipient.findMany({
      where: { campaignId },
      select: {
        id: true,
        status: true,
        contact: { select: { name: true, phoneNumber: true, id: true } }
      },
      skip,
      take: limit,
      orderBy: { contact: { name: 'asc' } }
    });

    return {
      data: recipients,
      total,
      page,
      limit
    };
  }

  async deleteRecipient(id: string) {
    const recipent = await this.prisma.campaignRecipient.findUnique({
      where: { id }
    });
    if (!recipent) {
      throw new BadRequestException('No recipeint found with this id');
    }
    await this.prisma.campaignRecipient.delete({ where: { id } });
    return recipent;
  }

  async findAll() {
    const campaigns = await this.prisma.campaign.findMany({
      include: {
        createdBy: { select: { name: true } },
        _count: {
          select: { recipients: true } // assumes relation name is `recipients`
        }
      },
      orderBy: {
        createdAt: 'desc'
      }
    });

    // Map to flatten count into `recipientCount`
    return campaigns.map((campaign) => ({
      ...campaign,
      recipientCount: campaign._count.recipients
    }));
  }

  async findOne(id: string) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id },
      include: {
        createdBy: {
          select: {
            name: true
          }
        }
      }
    });

    if (!campaign) {
      throw new NotFoundException('Campaign not found');
    }

    return campaign;
  }

  async update(id: string, updateCampaignDto: UpdateCampaignDto) {
    try {
      // Determine status based on whether campaign is being scheduled
      let statusUpdate = {};
      if (updateCampaignDto.scheduledAt !== undefined) {
        statusUpdate = {
          status: updateCampaignDto.scheduledAt 
            ? CampaignStatus.SCHEDULED 
            : CampaignStatus.DRAFT
        };
      }

      const updateData = {
        ...updateCampaignDto,
        ...(updateCampaignDto.scheduledAt && { 
          scheduledAt: new Date(updateCampaignDto.scheduledAt) 
        }),
        ...statusUpdate
      };

      return await this.prisma.campaign.update({
        where: { id },
        data: updateData
      });
    } catch (error) {
      this.logger.error('Error updating campaign', error.stack);
      throw new BadRequestException('Could not update campaign');
    }
  }

  async remove(id: string) {
    try {
      await this.prisma.campaignRecipient.deleteMany({
        where: { campaignId: id }
      });
      return await this.prisma.campaign.delete({
        where: { id }
      });
    } catch (error) {
      this.logger.error('Error deleting campaign', error.stack);
      throw new BadRequestException('Could not delete campaign');
    }
  }
  async getCampaignStatsById(campaignId: string) {
    try {
      // Verify campaign exists
      const campaign = await this.prisma.campaign.findUnique({
        where: { id: campaignId },
        select: { status: true, totalMinutes: true }
      });

      if (!campaign) {
        throw new NotFoundException('Campaign not found');
      }

      // Fetch recipient counts in a single query using groupBy
      const recipientStats = await this.prisma.campaignRecipient.groupBy({
        by: ['status'],
        where: { campaignId },
        _count: { status: true }
      });

      // Initialize counts
      let total = 0;
      let read = 0;
      let delivered = 0;
      let failed = 0;
      let skipped = 0;

      // Aggregate counts from groupBy result
      recipientStats.forEach((stat) => {
        total += stat._count.status;
        switch (stat.status) {
          case 'VIEWED':
            read = stat._count.status;
            break;
          case 'DELIVERED':
            delivered = stat._count.status;
            break;
          case 'FAILED':
            failed = stat._count.status;
            break;
          case 'SKIPPED':
            skipped = stat._count.status;
            break;
          default:
            // Other statuses (e.g., PENDING) are included in total but not tracked separately
            break;
        }
      });

      return {
        totalRecipients: total,
        readCount: read,
        deliveredCount: delivered,
        failedCount: failed,
        skippedCount: skipped,
        status: campaign.status,
        totalMinutes: campaign.totalMinutes || 0
      };
    } catch (error) {
      this.logger.error(
        `Failed to fetch stats for campaign ${campaignId}: ${error.message}`
      );
      if (error instanceof NotFoundException) {
        throw error;
      }
      throw new InternalServerErrorException('Failed to fetch campaign stats');
    }
  }

  async copyCampaign(
    campaignId: string,
    withContacts: boolean,
    name: string,
    userId: string
  ) {
    this.logger.log(
      `Copying campaign ${campaignId} (withContacts=${withContacts})`
    );
    try {
      // Load source campaign
      const source = await this.prisma.campaign.findUnique({
        where: { id: campaignId }
      });

      if (!source) {
        throw new NotFoundException('Campaign not found');
      }
      const campaignName = name ? name : `${source.name} (Copy)`;
      const newCampaign = await this.prisma.campaign.create({
        data: {
          name: campaignName,
          description: source.description ?? null,
          templateName: source.templateName ?? null,
          createdById: userId,
          // Explicit resets
          scheduledAt: null,
          senderId: null,
          status: 'DRAFT'
        }
      });

      if (withContacts) {
        const recipients = await this.prisma.campaignRecipient.findMany({
          where: { campaignId },
          select: { contactId: true }
        });
        if (recipients.length > 0) {
          const contactIds = recipients.map((r) => r.contactId);
          await this.prisma.campaignRecipient.createMany({
            data: contactIds.map((contactId) => ({
              campaignId: newCampaign.id,
              contactId,
              status: 'READY_TO_SEND'
            })),
            skipDuplicates: true
          });
        }
      }

      const created = await this.prisma.campaign.findUnique({
        where: { id: newCampaign.id },
        include: {
          _count: { select: { recipients: true } }
        }
      });

      return {
        ...created,
        recipientCount: created?._count?.recipients ?? 0
      };
    } catch (error) {
      this.logger.error('Error copying campaign', error.stack);
      if (error instanceof NotFoundException) throw error;
      throw new BadRequestException(
        error?.message ?? 'Could not copy campaign'
      );
    }
  }
}