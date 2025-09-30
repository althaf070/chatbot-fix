import { Injectable, Logger } from '@nestjs/common';
import { SlotService, SlotAvailability } from './slot.service';
import { DateUtil } from '../../util/date.util';
import { AiDecision, PetSpecies, PetGender, Intent } from './types';
import { PrismaService } from '../../prisma/prisma.service';
import { AiService } from './ai.service';
import { AiMode, BookingStep } from './types';

@Injectable()
export class BookingService {
  private readonly logger = new Logger(BookingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly slotService: SlotService,
    private readonly aiService: AiService,
  ) {}

  async handleBooking(
    contactId: string,
    conversationId: string,
    userText: string,
    existingSessionId?: string,
  ): Promise<{ action: 'ai' | 'human'; decision: AiDecision }> {
    try {
      const intentObj = await this.aiService.detectIntent(userText);

      let session = await this.getActiveSession(contactId, conversationId, existingSessionId);
      let decision: AiDecision;

      if (session) {
        // Re-detect intent with current step context
        const intentObjWithContext = await this.aiService.detectIntent(userText, session.step);
        if (intentObjWithContext.intent === 'general_query' || intentObjWithContext.intent === 'emergency') {
          this.logger.debug(`General query detected during booking step ${session.step}`);
          const context = this.buildContextFromSession(session);
          const { decision: aiDecision } = await this.aiService.decideReply(userText, context, session.step);
          decision = {
            answer: aiDecision.answer,
            confidence: aiDecision.confidence,
            reason: aiDecision.reason || '',
            mode: 'assistant',
            bookingDetails: null,
            interactiveList: null,
          };
          // Do not update session, keep the booking flow open
        } else if (['reschedule', 'change', 'cancel'].includes(intentObjWithContext.intent)) {
          decision = await this.handleNonBookingIntent(intentObjWithContext.intent as Intent, session);
        } else {
          // Assume continue booking, process deterministically
          const { updatedSession, inputProcessed } = this.processUserInput(userText, session, session.step as BookingStep);
          if (inputProcessed) {
            session = updatedSession;
            decision = await this.buildDecisionFromSession(updatedSession, userText);
          } else {
            // Repeat the current step question
            decision = await this.buildDecisionFromSession(session, userText);
            decision.answer = "Sorry, I didn't understand that. " + decision.answer;
            decision.reason = 'Invalid input for step, repeating question';
          }
        }
      } else {
        // No session, handle based on intent
        if (intentObj.intent === 'general_query' || intentObj.intent === 'emergency') {
          const { decision: aiDecision } = await this.aiService.decideReply(userText);
          decision = {
            answer: aiDecision.answer,
            confidence: aiDecision.confidence,
            reason: aiDecision.reason || '',
            mode: 'assistant',
            bookingDetails: null,
            interactiveList: null,
          };
          return { action: decision.confidence >= 0.8 ? 'ai' : 'human', decision };
        }

        if (['reschedule', 'change', 'cancel'].includes(intentObj.intent)) {
          decision = await this.handleNonBookingIntent(intentObj.intent as Intent, null);
          return { action: decision.confidence >= 0.8 ? 'ai' : 'human', decision };
        }

        if (intentObj.intent !== 'start_booking') {
          decision = this.fallbackResponse('unsupported_intent');
          return { action: 'human', decision };
        }

        // Start a new booking session
        session = await this.prisma.bookingSession.create({
          data: {
            contactId,
            conversationId,
            step: 'PET_NAME',
            askedQuestions: [],
            expiresAt: DateUtil.addHours(new Date(), 24),
          },
        });

        const { updatedSession, inputProcessed } = this.processUserInput(userText, session, 'petName');
        session = inputProcessed ? updatedSession : session;
        decision = await this.buildDecisionFromSession(session, userText);
      }

      // Update session if not general query, emergency, or non-booking intent
      if (session && !['general_query', 'emergency', 'reschedule', 'change', 'cancel'].includes(intentObj.intent)) {
        await this.prisma.bookingSession.update({
          where: { id: session.id },
          data: {
            petName: session.petName,
            species: session.species,
            gender: session.gender,
            service: session.service,
            date: session.date,
            time: session.time,
            consultant: session.consultant,
            consultantId: session.consultantId,
            note: session.note,
            bookingComplete: session.bookingComplete,
            askedQuestions: session.askedQuestions,
            step: session.step,
            updatedAt: new Date(),
          },
        });
      }

      const action: 'ai' | 'human' = decision.confidence >= 0.8 ? 'ai' : 'human';
      return { action, decision };
    } catch (error) {
      this.logger.error('Error handling booking', { error });
      const decision = this.fallbackResponse('booking_error');
      return { action: 'human', decision };
    }
  }

  private async handleNonBookingIntent(intent: Intent, session: any): Promise<AiDecision> {
    const answer = `For ${intent}ing your appointment, please call the clinic directly at +971 4 388 7688.`;
    return {
      answer,
      confidence: 0.9,
      reason: `${intent} request`,
      mode: 'assistant',
      bookingDetails: session ? { ...session } : null,
      interactiveList: null,
    };
  }

  private buildContextFromSession(session: any): string {
    let context = `User is in booking process. Current step: ${session.step}.\n`;
    context += `Current booking details: ${JSON.stringify(session)}\n`;
    return context;
  }

  private async getActiveSession(contactId: string, conversationId: string, sessionId?: string) {
    return this.prisma.bookingSession.findFirst({
      where: {
        OR: [
          { id: sessionId },
          { conversationId },
        ],
        contactId,
        bookingComplete: false,
        expiresAt: { gt: new Date() },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  private processUserInput(
    userText: string,
    session: any,
    currentStep: BookingStep
  ): { updatedSession: any; inputProcessed: boolean } {
    const updatedSession = { ...session, step: currentStep };
    const lowerText = userText.toLowerCase().trim();
    let inputProcessed = false;

    try {
      switch (currentStep) {
        case 'petName':
          const cleanPetName = this.sanitizePetName(userText.trim());
          if (cleanPetName && cleanPetName.length > 0) {
            updatedSession.petName = cleanPetName;
            inputProcessed = true;
          }
          break;

        case 'species':
          const detectedSpecies = this.extractSpeciesFromInput(lowerText);
          if (detectedSpecies) {
            updatedSession.species = detectedSpecies;
            inputProcessed = true;
          }
          break;

        case 'gender':
          const detectedGender = this.extractGenderFromInput(lowerText);
          if (detectedGender) {
            updatedSession.gender = detectedGender;
            inputProcessed = true;
          }
          break;

        case 'service':
          const detectedService = this.extractServiceFromInput(lowerText);
          if (detectedService) {
            updatedSession.service = detectedService;
            inputProcessed = true;
          }
          break;

        case 'date':
          const slotInfo = this.extractSlotInfoFromSelection(userText);
          if (slotInfo?.date) {
            updatedSession.date = slotInfo.date;
            if (slotInfo.consultant) updatedSession.consultant = slotInfo.consultant;
            if (slotInfo.consultantId) updatedSession.consultantId = slotInfo.consultantId;
            inputProcessed = true;
          } else {
            const dateTimeInfo = this.extractDateTimeFromText(lowerText);
            if (dateTimeInfo?.date) {
              updatedSession.date = dateTimeInfo.date;
              inputProcessed = true;
            }
          }
          break;

        case 'time':
          const timeSlotInfo = this.extractSlotInfoFromSelection(userText);
          if (timeSlotInfo?.time) {
            updatedSession.time = this.normalizeTime(timeSlotInfo.time);
            if (timeSlotInfo.consultant) updatedSession.consultant = timeSlotInfo.consultant;
            if (timeSlotInfo.consultantId) updatedSession.consultantId = timeSlotInfo.consultantId;
            if (timeSlotInfo.slotId) updatedSession.note = `Slot ID: ${timeSlotInfo.slotId}`;
            inputProcessed = true;
          } else {
            const timeInfo = this.extractDateTimeFromText(lowerText);
            if (timeInfo?.time) {
              updatedSession.time = this.normalizeTime(timeInfo.time);
              inputProcessed = true;
            }
          }
          break;

        case 'confirm':
          if (this.isConfirmationPositive(lowerText)) {
            updatedSession.bookingComplete = true;
            inputProcessed = true;
          } else if (this.isConfirmationNegative(lowerText)) {
            updatedSession.bookingComplete = false;
            inputProcessed = true;
          }
          break;
      }
    } catch (error) {
      this.logger.error('Error processing user input', { error, userText, currentStep });
    }

    updatedSession.step = this.determineNextStep(updatedSession);

    return { updatedSession, inputProcessed };
  }

  private async buildDecisionFromSession(session: any, userText: string): Promise<AiDecision> {
    const currentStep = session.step as BookingStep;
    let decision: AiDecision = {
      answer: '',
      confidence: 0.9,
      reason: 'Processing booking step',
      mode: 'booking',
      bookingDetails: { ...session },
      interactiveList: null,
    };

    decision = await this.buildDecisionForStep(currentStep, session, userText, decision);

    return decision;
  }

  private async buildDecisionForStep(
    step: BookingStep,
    session: any,
    userText: string,
    decision: AiDecision
  ): Promise<AiDecision> {
    switch (step) {
      case 'petName':
        decision.answer = "Please tell me your pet's name.";
        decision.reason = 'Collecting pet name for booking';
        break;
      case 'species':
        decision = this.handleSpeciesStep(session);
        break;
      case 'gender':
        decision = this.handleGenderStep(session);
        break;
      case 'service':
        decision = this.handleServiceStep(session);
        break;
      case 'date':
        decision = await this.handleDateStep(session);
        break;
      case 'time':
        decision = await this.handleTimeStep(session);
        break;
      case 'confirm':
        decision = this.handleConfirmStep(session, userText);
        break;
      default:
        decision.answer = "Let's continue with your booking.";
        decision.reason = 'Continuing booking process';
        break;
    }

    if (step === 'time' && session.time && session.date && session.service && session.petName && session.species && session.gender && !session.bookingComplete) {
      if (decision.bookingDetails) {
        decision.bookingDetails.step = 'confirm';
      }
    }

    return decision;
  }

  private handleSpeciesStep(session: any): AiDecision {
    const displayPetName = session.petName ? session.petName.replace(/[<>"'&]/g, '').trim() : 'your pet';
    const interactiveList = {
      headerText: `Pet Type for ${displayPetName}`,
      bodyText: `What type of pet is ${displayPetName}? Please select from the buttons below:`,
      footerText: 'Choose the option that best describes your pet',
      buttonText: 'Select Pet Type',
      interactiveType: 'button' as const,
      buttons: [
        { type: 'reply' as const, reply: { id: 'species_dog', title: '🐕 Dog' } },
        { type: 'reply' as const, reply: { id: 'species_cat', title: '🐱 Cat' } },
      ],
      sections: [],
    };

    return {
      answer: interactiveList.bodyText,
      confidence: 0.95,
      reason: 'Presenting pet species options as interactive buttons',
      mode: 'booking',
      bookingDetails: { ...session, step: 'species' },
      interactiveList,
    };
  }

  private handleGenderStep(session: any): AiDecision {
    const displayPetName = session.petName ? session.petName.replace(/[<>"'&]/g, '').trim() : 'your pet';
    const species = session.species ? session.species.charAt(0).toUpperCase() + session.species.slice(1) : 'pet';
    const interactiveList = {
      headerText: `Pet Gender for ${displayPetName}`,
      bodyText: `What is ${displayPetName}'s gender? Please select from the buttons below:`,
      footerText: 'Choose the option that best describes your pet',
      buttonText: 'Select Gender',
      interactiveType: 'button' as const,
      buttons: [
        { type: 'reply' as const, reply: { id: 'gender_male', title: '♂ Male' } },
        { type: 'reply' as const, reply: { id: 'gender_female', title: '♀ Female' } },
      ],
      sections: [],
    };

    return {
      answer: interactiveList.bodyText,
      confidence: 0.95,
      reason: 'Presenting pet gender options as interactive buttons',
      mode: 'booking',
      bookingDetails: { ...session, step: 'gender' },
      interactiveList,
    };
  }

  private handleServiceStep(session: any): AiDecision {
    const services = [
      'wellness',
      'vaccinations',
      'diagnostics',
      'surgery',
      'dental',
      'grooming',
      'boarding',
      'home visits',
      'pick-up/drop-off',
    ];

    const interactiveList = {
      headerText: `Services for ${session.petName || 'your pet'}`,
      bodyText: `Please select a service for ${session.petName || 'your pet'} (${session.species || 'pet'}):`,
      footerText: 'Tap to select a service',
      buttonText: 'Choose Service',
      interactiveType: 'list' as const,
      sections: [
        {
          title: 'Available Services',
          rows: services.map((service, index) => ({
            id: `service_${index}`,
            title: service.charAt(0).toUpperCase() + service.slice(1),
            description: `Book ${service} for ${session.petName || 'your pet'}`,
          })),
        },
      ],
    };

    return {
      answer: interactiveList.bodyText,
      confidence: 0.9,
      reason: 'Presenting service options',
      mode: 'booking',
      bookingDetails: { ...session, step: 'service' },
      interactiveList,
    };
  }

  private async handleDateStep(session: any): Promise<AiDecision> {
    const slots = await this.slotService.getNextDaysSlots(5);
    const availableSlots = slots.filter((slot) => slot.consultantSlots.some((cs) => cs.times.length > 0));

    if (availableSlots.length === 0) {
      return {
        answer: 'No slots available for the next 5 days. Please call +971 4 388 7688 to schedule.',
        confidence: 0.9,
        reason: 'No available slots',
        mode: 'booking',
        bookingDetails: { ...session, step: 'date' },
        interactiveList: null,
      };
    }

    const interactiveList = this.createInteractiveSlotsList(availableSlots, session.petName);
    if (!interactiveList) {
      return {
        answer: 'Unable to fetch slots. Please call +971 4 388 7688 to schedule.',
        confidence: 0.7,
        reason: 'Slot list creation error',
        mode: 'booking',
        bookingDetails: { ...session, step: 'date' },
        interactiveList: null,
      };
    }

    return {
      answer: interactiveList.bodyText,
      confidence: 0.9,
      reason: 'Presenting available dates',
      mode: 'booking',
      bookingDetails: { ...session, step: 'date' },
      interactiveList,
    };
  }

  private async handleTimeStep(session: any): Promise<AiDecision> {
    if (!session?.date) {
      return {
        answer: 'Please select a date first.',
        confidence: 0.9,
        reason: 'Missing date',
        mode: 'booking',
        bookingDetails: { ...session, step: 'date' },
        interactiveList: await this.getFallbackDateList(session),
      };
    }

    const slot = await this.slotService.fetchSlotsForDate(new Date(session.date));
    if (!slot || !slot.consultantSlots.some((cs) => cs.times.length > 0)) {
      return {
        answer: `No slots available on ${session.date}. Would you like to choose another date?`,
        confidence: 0.9,
        reason: 'No slots for selected date',
        mode: 'booking',
        bookingDetails: { ...session, step: 'date', date: undefined },
        interactiveList: await this.getFallbackDateList(session),
      };
    }

    const interactiveList = this.createInteractiveSlotsList([slot], session.petName);
    if (!interactiveList) {
      return {
        answer: 'Unable to create time slot list. Please call +971 4 388 7688 to schedule.',
        confidence: 0.7,
        reason: 'Time slot list creation error',
        mode: 'booking',
        bookingDetails: { ...session, step: 'date' },
        interactiveList: null,
      };
    }

    return {
      answer: interactiveList.bodyText,
      confidence: 0.9,
      reason: 'Presenting available times',
      mode: 'booking',
      bookingDetails: { ...session, step: 'time' },
      interactiveList,
    };
  }

  private handleConfirmStep(session: any, userText: string): AiDecision {
    const lowerText = userText.toLowerCase();

    const validationResult = this.validateBookingDetails(session);
    if (!validationResult.isValid) {
      return {
        answer: `Please provide the missing information: ${validationResult.missingFields.join(', ')}.`,
        confidence: 0.9,
        reason: 'Missing required booking details',
        mode: 'booking',
        bookingDetails: { ...session, step: validationResult.nextStep },
        interactiveList: null,
      };
    }

    if (this.isConfirmationPositive(lowerText)) {
      const petName = session.petName || 'your pet';
      const serviceName = session.service || 'appointment';
      const formattedDate = this.formatDateForUserDisplay(session.date);
      const formattedTime = this.formatTimeForUserDisplay(session.time);
      const doctorName = session.consultant || 'our veterinary team';

      return {
        answer: `🎉 Wonderful! Your ${serviceName} appointment for ${petName} on ${formattedDate} at ${formattedTime} has been successfully booked!

We're excited to see ${petName}.
👨‍⚕️ ${doctorName} will be ready to help!

Our team will contact you soon.
📍 The Ark Animal Clinic - Binghatti Pearls Building, Shop 5, Nad Hessa, Dubai Silicon Oasis
Emergency: +971 50 853 6277 | Clinic: +971 4 388 7688`,
        confidence: 1.0,
        reason: 'Booking confirmed',
        mode: 'booking',
        bookingDetails: { ...session, bookingComplete: true, step: 'confirm' },
        interactiveList: null,
      };
    } else if (this.isConfirmationNegative(lowerText)) {
      return {
        answer: `No problem! Let's start over. Please provide your pet's name.`,
        confidence: 0.9,
        reason: 'User declined confirmation, restarting booking',
        mode: 'booking',
        bookingDetails: { ...session, bookingComplete: false, step: 'petName' },
        interactiveList: null,
      };
    }

    const petName = session.petName || 'your pet';
    const serviceName = session.service || 'appointment';
    const formattedDate = this.formatDateForUserDisplay(session.date);
    const formattedTime = this.formatTimeForUserDisplay(session.time);
    const doctorInfo = session.consultant ? ` with ${session.consultant}` : '';

    const interactiveList = {
      headerText: `Confirm Appointment for ${petName}`,
      bodyText: `Please confirm ${petName}'s ${serviceName} appointment on ${formattedDate} at ${formattedTime}${doctorInfo}:`,
      footerText: 'Select an option to proceed',
      buttonText: 'Confirm Booking',
      interactiveType: 'button' as const,
      buttons: [
        { type: 'reply' as const, reply: { id: 'confirm_yes', title: '✓ Yes, Confirm' } },
        { type: 'reply' as const, reply: { id: 'confirm_no', title: '✗ No, Make Changes' } },
      ],
      sections: [],
    };

    return {
      answer: interactiveList.bodyText,
      confidence: 0.9,
      reason: 'Awaiting booking confirmation',
      mode: 'booking',
      bookingDetails: { ...session, step: 'confirm' },
      interactiveList,
    };
  }

  private sanitizePetName(petName: string): string {
    return petName
      .replace(/[^a-zA-Z0-9\s\-\.\'À-\u017F]/g, '')
      .trim()
      .substring(0, 50);
  }

  private extractSpeciesFromInput(lowerText: string): PetSpecies | null {
    if (/\b(dog|dogs|puppy|puppies|canine)\b/i.test(lowerText) || lowerText.includes('species_dog') || lowerText.includes('🐕')) {
      return PetSpecies.DOG;
    } else if (/\b(cat|cats|kitten|kittens|feline)\b/i.test(lowerText) || lowerText.includes('species_cat') || lowerText.includes('🐱')) {
      return PetSpecies.CAT;
    }
    return null;
  }

  private extractGenderFromInput(lowerText: string): PetGender | null {
    if (/\b(male|boy|man|him|he)\b/i.test(lowerText) || lowerText.includes('gender_male') || lowerText.includes('♂')) {
      return PetGender.MALE;
    } else if (/\b(female|girl|woman|her|she)\b/i.test(lowerText) || lowerText.includes('gender_female') || lowerText.includes('♀')) {
      return PetGender.FEMALE;
    }
    return null;
  }

  private extractServiceFromInput(lowerText: string): string | null {
    const services = [
      'wellness',
      'vaccinations',
      'diagnostics',
      'surgery',
      'dental',
      'grooming',
      'boarding',
      'home visits',
      'pick-up/drop-off',
      'deworming',
      'emergency',
    ];
    return services.find((service) => lowerText.includes(service)) || null;
  }

  private extractSlotInfoFromSelection(userText: string): {
    consultant?: string;
    consultantId?: string;
    date?: string;
    time?: string;
    slotId?: string;
  } | null {
    const slotIdMatch = userText.match(/slot_([0-9-]+)_([0-9:]+)_([a-f0-9-]+)/i);
    if (slotIdMatch) {
      const [, date, time, consultantId] = slotIdMatch;
      return {
        slotId: slotIdMatch[0],
        date,
        time,
        consultantId,
      };
    }
    return null;
  }

  private extractDateTimeFromText(lowerText: string): { date?: string; time?: string } | null {
    const dateMatch = lowerText.match(/\b(202[0-5]-\d{2}-\d{2}|tomorrow|next\s+\w+day)\b/i);
    const timeMatch = lowerText.match(/\b(\d{1,2}:\d{2}\s*(?:am|pm)?)\b/i);

    const result: { date?: string; time?: string } = {};

    if (dateMatch) {
      if (dateMatch[0].toLowerCase() === 'tomorrow') {
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        result.date = DateUtil.formatDate(tomorrow);
      } else if (dateMatch[0].toLowerCase().startsWith('next')) {
        const dayOfWeek = dateMatch[0].toLowerCase().replace('next ', '');
        const targetDay = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(dayOfWeek);
        if (targetDay >= 0) {
          const today = new Date();
          const daysUntil = (targetDay + 7 - today.getDay()) % 7 || 7;
          const nextDate = new Date();
          nextDate.setDate(today.getDate() + daysUntil);
          result.date = DateUtil.formatDate(nextDate);
        }
      } else {
        result.date = dateMatch[0];
      }
    }

    if (timeMatch) {
      let time = timeMatch[0];
      if (!time.toLowerCase().includes('am') && !time.toLowerCase().includes('pm')) {
        const hours = parseInt(time.split(':')[0], 10);
        time = `${hours % 12 || 12}:${time.split(':')[1]} ${hours >= 12 ? 'PM' : 'AM'}`;
      }
      result.time = time;
    }

    return Object.keys(result).length > 0 ? result : null;
  }

  private normalizeTime(time: string): string {
    try {
      const [timePart, period] = time.split(' ');
      let [hours, minutes] = timePart.split(':').map(Number);
      if (period?.toLowerCase() === 'pm' && hours !== 12) hours += 12;
      if (period?.toLowerCase() === 'am' && hours === 12) hours = 0;
      return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
    } catch {
      return time;
    }
  }

  private isConfirmationPositive(lowerText: string): boolean {
    return /\b(confirm_yes|yes|confirm|book|proceed|ok|okay|sure|absolutely|definitely)\b/i.test(lowerText);
  }

  private isConfirmationNegative(lowerText: string): boolean {
    return /\b(confirm_no|no|cancel|stop|abort|decline|reject)\b/i.test(lowerText);
  }

  private validateBookingDetails(session: any): {
    isValid: boolean;
    missingFields: string[];
    nextStep: BookingStep;
  } {
    const missingFields: string[] = [];
    let nextStep: BookingStep = 'petName';

    if (!session?.petName) {
      missingFields.push('pet name');
      nextStep = 'petName';
    } else if (!session?.species) {
      missingFields.push('pet species (dog/cat)');
      nextStep = 'species';
    } else if (!session?.gender) {
      missingFields.push('pet gender');
      nextStep = 'gender';
    } else if (!session?.service) {
      missingFields.push('service type');
      nextStep = 'service';
    } else if (!session?.date) {
      missingFields.push('appointment date');
      nextStep = 'date';
    } else if (!session?.time) {
      missingFields.push('appointment time');
      nextStep = 'time';
    }

    return {
      isValid: missingFields.length === 0,
      missingFields,
      nextStep,
    };
  }

  private formatDateForUserDisplay(dateStr: string): string {
    try {
      const date = new Date(dateStr);
      return date.toLocaleDateString('en-US', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });
    } catch {
      return dateStr;
    }
  }

  private formatTimeForUserDisplay(timeStr: string): string {
    try {
      const [hours, minutes] = timeStr.split(':').map(Number);
      const ampm = hours >= 12 ? 'PM' : 'AM';
      const displayHours = hours % 12 || 12;
      return `${displayHours}:${minutes.toString().padStart(2, '0')} ${ampm}`;
    } catch {
      return timeStr;
    }
  }

  private createInteractiveSlotsList(
    slots: SlotAvailability[],
    petName?: string | null
  ): AiDecision['interactiveList'] | null {
    if (!slots || slots.length === 0) return null;

    const pet = petName ? ` for ${petName}` : '';
    const headerText = `Available Appointments${pet}`;
    const bodyText = `Please select your preferred appointment slot${pet}:`;
    const footerText = 'Tap to select your preferred time';
    const buttonText = 'Choose Slot';
    const interactiveType = 'list' as const;

    const sections = slots
      .map((slot) => {
        const d = new Date(slot.date);
        const dayName = d.toLocaleDateString('en-US', { weekday: 'long' });
        const formattedDate = this.formatDateForDisplay(d);

        const rows = slot.consultantSlots
          .filter((cs) => cs.times.length > 0)
          .flatMap((cs) =>
            cs.times.map((time, index) => ({
              id: `slot_${slot.date}_${time}_${cs.consultantId}`,
              title: `${this.formatTimeForUserDisplay(time)} with ${cs.consultant}`,
              description: `Book with ${cs.consultant} on ${formattedDate}`,
            }))
          );

        if (rows.length === 0) return null;

        return {
          title: `${dayName}, ${formattedDate}`,
          rows,
        };
      })
      .filter((section): section is { title: string; rows: { id: string; title: string; description: string }[] } => section !== null);

    if (sections.length === 0) return null;

    return { headerText, bodyText, footerText, buttonText, sections, interactiveType };
  }

  private formatDateForDisplay(date: Date): string {
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }

  private async getFallbackDateList(session: any): Promise<AiDecision['interactiveList'] | null> {
    const slots = await this.slotService.getNextDaysSlots(5);
    const availableSlots = slots.filter((slot) => slot.consultantSlots.some((cs) => cs.times.length > 0));
    if (availableSlots.length === 0) return null;
    return this.createInteractiveSlotsList(availableSlots, session?.petName || null);
  }

  private determineNextStep(session: any): BookingStep {
    if (!session.petName) return 'petName';
    if (!session.species) return 'species';
    if (!session.gender) return 'gender';
    if (!session.service) return 'service';
    if (!session.date) return 'date';
    if (!session.time) return 'time';
    if (!session.bookingComplete) return 'confirm';
    return 'confirm';
  }

  private fallbackResponse(reason: string): AiDecision {
    return {
      answer: "Sorry, I'm unable to process your request. A human will follow up soon.",
      confidence: 0,
      reason,
      mode: 'assistant',
      bookingDetails: null,
      interactiveList: null,
    };
  }
}