import { Injectable, Logger } from '@nestjs/common';
import { SlotService, SlotAvailability } from './slot.service';
import { DateUtil } from '../../util/date.util';
import { AiDecision, PetSpecies, PetGender, Intent, BookingStep, AiMode } from './types';
import { PrismaService } from '../../prisma/prisma.service';
import { AiService } from './ai.service';



// Define booking events
type BookingEvent =
  | { type: 'START_BOOKING' }
  | { type: 'CONFIRM_BOOKING' }
  | { type: 'CANCEL_BOOKING' }
  | { type: 'PROVIDE_PET_NAME'; petName: string }
  | { type: 'PROVIDE_SPECIES'; species: PetSpecies }
  | { type: 'PROVIDE_GENDER'; gender: PetGender }
  | { type: 'PROVIDE_SERVICE'; service: string }
  | { type: 'PROVIDE_DATE'; date: string }
  | { type: 'PROVIDE_TIME'; time: string }
  | { type: 'RESET_BOOKING' }
  | { type: 'HANDLE_INTERRUPTION' }
  | { type: 'ERROR'; error: string };



interface BookingSession {
  id: string;
  contactId: string;
  conversationId: string;
  step: BookingStep;
  petName?: string | null;
  species?: PetSpecies | null;
  gender?: PetGender | null;
  service?: string | null;
  date?: string | null;
  time?: string | null;
  consultant?: string | null;
  consultantId?: string | null;
  note?: string | null;
  bookingComplete: boolean;
  askedQuestions: any[];
  createdAt: Date;
  updatedAt: Date;
  expiresAt?: Date | null;
  stateValue?: string;
  stateContext?: any;
  lastUserInput?: string; // Add this missing property
  slot?: string | null; // Add slot property
  appointmentId?: string | null; // Add appointmentId property
  status?: string | null; // Add status property
}

@Injectable()
export class BookingService {
  private readonly logger = new Logger(BookingService.name);
  private readonly SESSION_EXPIRY_HOURS = 24;

  // Map between our state machine states and booking steps
  private readonly stateToStepMap: Record<string, BookingStep> = {
    'confirmingBooking': 'petName',
    'collectingPetName': 'petName',
    'collectingSpecies': 'species',
    'collectingGender': 'gender',
    'collectingService': 'service',
    'collectingDate': 'date',
    'collectingTime': 'time',
    'confirmingDetails': 'confirm',
    'completed': 'confirm',
    'cancelled': 'confirm',
    'interrupted': 'petName',
  };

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
    this.logger.debug(`🚀 Starting booking flow`, { 
      contactId, 
      userText: userText.substring(0, 50),
      existingSessionId 
    });

    try {
      // Step 1: Get or create booking session with state
      let session = await this.getOrCreateSession(contactId, conversationId, existingSessionId);
      
      // Step 2: Process user input and update state
      const updatedSession = await this.processUserInputWithState(session, userText);
      
      // Step 3: Save updated session state
      await this.saveSessionState(updatedSession);
      
      // Step 4: Build appropriate response based on current state
      const decision = await this.buildDecisionFromState(updatedSession, userText);
      
      this.logger.debug(`✅ Booking flow completed`, {
        sessionId: updatedSession.id,
        state: updatedSession.stateValue,
        step: updatedSession.step,
        confidence: decision.confidence
      });

      const action: 'ai' | 'human' = decision.confidence >= 0.8 ? 'ai' : 'human';
      return { action, decision };

    } catch (error) {
      this.logger.error('❌ Critical booking error', { 
        error: error.message,
        contactId,
        conversationId
      });
      
      const decision = this.createErrorResponse('booking_processing_error');
      return { action: 'human', decision };
    }
  }

  private async getOrCreateSession(
    contactId: string, 
    conversationId: string, 
    sessionId?: string
  ): Promise<BookingSession> {
    let session = await this.getActiveSession(contactId, conversationId, sessionId);
    
    if (!session) {
      this.logger.debug('🆕 Creating new booking session with initial state');
      session = await this.createNewSession(contactId, conversationId);
    } else {
      this.logger.debug('📋 Found existing session', { 
        sessionId: session.id, 
        state: session.stateValue,
        step: session.step 
      });
    }

    return session;
  }

  private async processUserInputWithState(
    session: BookingSession,
    userText: string
  ): Promise<BookingSession> {
    const updatedSession = { ...session };
    updatedSession.lastUserInput = userText;

    // Determine the current state based on the step and existing data
    let currentState = 'idle';
    if (!session.stateValue) {
      // Map step to appropriate initial state
      switch (session.step) {
        case 'petName':
          currentState = session.petName ? 'collectingSpecies' : 'collectingPetName';
          break;
        case 'species':
          currentState = session.species ? 'collectingGender' : 'collectingSpecies';
          break;
        case 'gender':
          currentState = session.gender ? 'collectingService' : 'collectingGender';
          break;
        case 'service':
          currentState = session.service ? 'collectingDate' : 'collectingService';
          break;
        case 'date':
          currentState = session.date ? 'collectingTime' : 'collectingDate';
          break;
        case 'time':
          currentState = session.time ? 'confirmingDetails' : 'collectingTime';
          break;
        case 'confirm':
          currentState = 'confirmingDetails';
          break;
        default:
          currentState = 'idle';
      }
    } else {
      currentState = session.stateValue;
    }

    this.logger.debug(`🔄 Processing input in state: ${currentState}`, { userText });

    try {
      // Determine the appropriate event based on user input and current state
      const event = await this.determineEventFromStateValue(currentState, userText, session);
      
      if (event) {
        // Manually handle state transitions since xstate v5 has complex API
        const newState = this.getNextState(currentState, event);
        
        // Update session with new state
        updatedSession.stateValue = newState;
        updatedSession.step = this.stateToStepMap[newState] || 'petName';
        
        // Apply event-specific updates to session
        await this.applyEventToSession(updatedSession, event, userText);
        
        this.logger.debug(`🔄 State transition`, {
          from: currentState,
          to: newState,
          event: event.type
        });
      } else {
        this.logger.debug('⚠️  No event determined for input', { userText });
      }

      updatedSession.updatedAt = new Date();

    } catch (error) {
      this.logger.error('❌ State processing error', { error: error.message });
      updatedSession.stateValue = 'errored';
      updatedSession.step = 'petName';
    }

    return updatedSession;
  }

  private getNextState(currentState: string, event: BookingEvent): string {
    // Simple state transition logic based on current state and event type
    switch (currentState) {
      case 'idle':
        if (event.type === 'START_BOOKING') return 'confirmingBooking';
        break;
      case 'confirmingBooking':
        switch (event.type) {
          case 'CONFIRM_BOOKING': return 'collectingPetName';
          case 'CANCEL_BOOKING': return 'cancelled';
          case 'PROVIDE_PET_NAME': return 'collectingSpecies';
        }
        break;
      case 'collectingPetName':
        switch (event.type) {
          case 'PROVIDE_PET_NAME': return 'collectingSpecies';
          case 'CANCEL_BOOKING': return 'cancelled';
          case 'HANDLE_INTERRUPTION': return 'interrupted';
        }
        break;
      case 'collectingSpecies':
        switch (event.type) {
          case 'PROVIDE_SPECIES': return 'collectingGender';
          case 'CANCEL_BOOKING': return 'cancelled';
          case 'HANDLE_INTERRUPTION': return 'interrupted';
        }
        break;
      case 'collectingGender':
        switch (event.type) {
          case 'PROVIDE_GENDER': return 'collectingService';
          case 'CANCEL_BOOKING': return 'cancelled';
          case 'HANDLE_INTERRUPTION': return 'interrupted';
        }
        break;
      case 'collectingService':
        switch (event.type) {
          case 'PROVIDE_SERVICE': return 'collectingDate';
          case 'CANCEL_BOOKING': return 'cancelled';
          case 'HANDLE_INTERRUPTION': return 'interrupted';
        }
        break;
      case 'collectingDate':
        switch (event.type) {
          case 'PROVIDE_DATE': return 'collectingTime';
          case 'CANCEL_BOOKING': return 'cancelled';
          case 'HANDLE_INTERRUPTION': return 'interrupted';
        }
        break;
      case 'collectingTime':
        switch (event.type) {
          case 'PROVIDE_TIME': return 'confirmingDetails';
          case 'CANCEL_BOOKING': return 'cancelled';
          case 'HANDLE_INTERRUPTION': return 'interrupted';
        }
        break;
      case 'confirmingDetails':
        switch (event.type) {
          case 'CONFIRM_BOOKING': return 'completed';
          case 'CANCEL_BOOKING': return 'cancelled';
          case 'RESET_BOOKING': return 'collectingPetName';
          case 'HANDLE_INTERRUPTION': return 'interrupted';
        }
        break;
      case 'interrupted':
        switch (event.type) {
          case 'START_BOOKING': return 'confirmingBooking';
          case 'PROVIDE_PET_NAME': return 'collectingSpecies';
          case 'PROVIDE_SPECIES': return 'collectingGender';
          case 'PROVIDE_GENDER': return 'collectingService';
          case 'PROVIDE_SERVICE': return 'collectingDate';
          case 'PROVIDE_DATE': return 'collectingTime';
          case 'PROVIDE_TIME': return 'confirmingDetails';
        }
        break;
      case 'completed':
      case 'cancelled':
        // Final states, no transitions
        return currentState;
      case 'errored':
        if (event.type === 'RESET_BOOKING') return 'idle';
        break;
    }
    
    // Default: stay in current state
    return currentState;
  }

  private async determineEventFromStateValue(
    stateValue: string,
    userText: string,
    session: BookingSession
  ): Promise<BookingEvent | null> {
    const lowerText = userText.toLowerCase().trim();

    this.logger.debug(`🎯 Determining event for state: ${stateValue}`, { userText });

    // Handle button replies first (unambiguous)
    if (this.isButtonReply(userText)) {
      return this.handleButtonReplyEvent(userText, stateValue);
    }

    // Handle based on current state
    switch (stateValue) {
      case 'idle':
      case 'confirmingBooking':
        return await this.handleStartStateEvents(userText, lowerText, session);
      
      case 'collectingPetName':
        return await this.handlePetNameEvents(userText, lowerText);
      
      case 'collectingSpecies':
        return this.handleSpeciesEvents(userText, lowerText);
      
      case 'collectingGender':
        return this.handleGenderEvents(userText, lowerText);
      
      case 'collectingService':
        return this.handleServiceEvents(userText, lowerText);
      
      case 'collectingDate':
        return this.handleDateEvents(userText, lowerText);
      
      case 'collectingTime':
        return this.handleTimeEvents(userText, lowerText);
      
      case 'confirmingDetails':
        return this.handleConfirmationEvents(userText, lowerText);
      
      case 'interrupted':
        return await this.handleInterruptedStateEvents(userText, lowerText, session);
      
      default:
        return null;
    }
  }

  private async handleStartStateEvents(
    userText: string, 
    lowerText: string, 
    session: BookingSession
  ): Promise<BookingEvent | null> {
    // Check if this is a booking intent
    const intent = await this.aiService.detectIntent(userText);
    
    // If we already have some booking information, continue the flow instead of restarting
    if (session.petName || session.species || session.gender || session.service || session.date || session.time) {
      // Try to extract any new information from the user input
      const petName = await this.extractPetName(userText);
      if (petName && !session.petName) {
        this.logger.debug(`🎯 Direct pet name provided in start state: ${petName}`);
        return { type: 'PROVIDE_PET_NAME', petName };
      }
      
      const species = this.extractSpecies(userText);
      if (species && !session.species) {
        return { type: 'PROVIDE_SPECIES', species };
      }
      
      const gender = this.extractGender(userText);
      if (gender && !session.gender) {
        return { type: 'PROVIDE_GENDER', gender };
      }
      
      const service = this.extractService(userText);
      if (service && !session.service) {
        return { type: 'PROVIDE_SERVICE', service };
      }
      
      // If we have a booking intent and some information, just continue
      if (intent.intent === 'start_booking') {
        // If we don't have pet name yet, ask for it
        if (!session.petName) {
          return { type: 'START_BOOKING' };
        }
        // If we have pet name but not species, continue to species
        else if (!session.species) {
          return { type: 'PROVIDE_PET_NAME', petName: session.petName || '' };
        }
        // If we have species but not gender, continue to gender
        else if (!session.gender) {
          return { type: 'PROVIDE_SPECIES', species: session.species || PetSpecies.DOG };
        }
        // If we have gender but not service, continue to service
        else if (!session.service) {
          return { type: 'PROVIDE_GENDER', gender: session.gender || PetGender.MALE };
        }
        // If we have service but not date, continue to date
        else if (!session.date) {
          return { type: 'PROVIDE_SERVICE', service: session.service || '' };
        }
        // If we have date but not time, continue to time
        else if (!session.time) {
          return { type: 'PROVIDE_DATE', date: session.date || '' };
        }
        // If we have all information, confirm
        else {
          return { type: 'CONFIRM_BOOKING' };
        }
      }
    }
    
    if (intent.intent === 'start_booking' || this.isConfirmationPositive(lowerText)) {
      return { type: 'START_BOOKING' };
    }
    
    if (this.isConfirmationNegative(lowerText)) {
      return { type: 'CANCEL_BOOKING' };
    }
    
    // Smart progression: if user provides pet name directly, skip to that step
    const petName = await this.extractPetName(userText);
    if (petName && !session.petName) {
      this.logger.debug(`🎯 Direct pet name provided in start state: ${petName}`);
      return { type: 'PROVIDE_PET_NAME', petName };
    }
    
    return null;
  }

  private async handlePetNameEvents(userText: string, lowerText: string): Promise<BookingEvent | null> {
    if (this.isConfirmationNegative(lowerText)) {
      return { type: 'CANCEL_BOOKING' };
    }
    
    const petName = await this.extractPetName(userText);
    if (petName) {
      return { type: 'PROVIDE_PET_NAME', petName };
    }
    
    return null;
  }

  private handleSpeciesEvents(userText: string, lowerText: string): BookingEvent | null {
    if (this.isConfirmationNegative(lowerText)) {
      return { type: 'CANCEL_BOOKING' };
    }
    
    const species = this.extractSpecies(userText);
    if (species) {
      return { type: 'PROVIDE_SPECIES', species };
    }
    
    return null;
  }

  private handleGenderEvents(userText: string, lowerText: string): BookingEvent | null {
    if (this.isConfirmationNegative(lowerText)) {
      return { type: 'CANCEL_BOOKING' };
    }
    
    const gender = this.extractGender(userText);
    if (gender) {
      return { type: 'PROVIDE_GENDER', gender };
    }
    
    return null;
  }

  private handleServiceEvents(userText: string, lowerText: string): BookingEvent | null {
    if (this.isConfirmationNegative(lowerText)) {
      return { type: 'CANCEL_BOOKING' };
    }
    
    const service = this.extractService(userText);
    if (service) {
      return { type: 'PROVIDE_SERVICE', service };
    }
    
    return null;
  }

  private handleDateEvents(userText: string, lowerText: string): BookingEvent | null {
    if (this.isConfirmationNegative(lowerText)) {
      return { type: 'CANCEL_BOOKING' };
    }
    
    const dateInfo = this.extractDate(userText);
    if (dateInfo?.date) {
      return { type: 'PROVIDE_DATE', date: dateInfo.date };
    }
    
    return null;
  }

  private handleTimeEvents(userText: string, lowerText: string): BookingEvent | null {
    if (this.isConfirmationNegative(lowerText)) {
      return { type: 'CANCEL_BOOKING' };
    }
    
    const timeInfo = this.extractTime(userText);
    if (timeInfo?.time) {
      return { type: 'PROVIDE_TIME', time: timeInfo.time };
    }
    
    // Also check if this is a slot selection
    if (userText.startsWith('slot_')) {
      const timeInfo = this.extractTime(userText);
      if (timeInfo?.time) {
        return { type: 'PROVIDE_TIME', time: timeInfo.time };
      }
    }
    
    return null;
  }

  private handleConfirmationEvents(userText: string, lowerText: string): BookingEvent | null {
    // Check for explicit confirmation button IDs or text
    if (userText.includes('confirm_yes') || 
        userText.includes('✅ Yes, Confirm Booking') || 
        (userText.includes('✅') && userText.toLowerCase().includes('confirm')) ||
        this.isConfirmationPositive(lowerText)) {
      return { type: 'CONFIRM_BOOKING' };
    }
    
    if (userText.includes('confirm_no') || 
        userText.includes('❌ No, Make Changes') || 
        (userText.includes('❌') && userText.toLowerCase().includes('no')) ||
        this.isConfirmationNegative(lowerText)) {
      return { type: 'RESET_BOOKING' };
    }
    
    return null;
  }

  private async handleInterruptedStateEvents(
    userText: string, 
    lowerText: string, 
    session: BookingSession
  ): Promise<BookingEvent | null> {
    // Try to extract any booking-related information from the interruption
    const petName = await this.extractPetName(userText);
    if (petName && !session.petName) {
      return { type: 'PROVIDE_PET_NAME', petName };
    }
    
    const species = this.extractSpecies(userText);
    if (species && !session.species) {
      return { type: 'PROVIDE_SPECIES', species };
    }
    
    const gender = this.extractGender(userText);
    if (gender && !session.gender) {
      return { type: 'PROVIDE_GENDER', gender };
    }
    
    const service = this.extractService(userText);
    if (service && !session.service) {
      return { type: 'PROVIDE_SERVICE', service };
    }
    
    // If it's clearly a booking intent, restart
    const intent = await this.aiService.detectIntent(userText);
    if (intent.intent === 'start_booking') {
      return { type: 'START_BOOKING' };
    }
    
    return null;
  }

  private handleButtonReplyEvent(userText: string, currentState: string): BookingEvent | null {
    // Handle confirmation buttons first
    if (userText.includes('confirm_yes') || 
        userText.includes('✅ Yes, Confirm Booking') || 
        (userText.includes('✅') && userText.toLowerCase().includes('confirm'))) {
      return { type: 'CONFIRM_BOOKING' };
    }
    
    if (userText.includes('confirm_no') || 
        userText.includes('❌ No, Make Changes') || 
        (userText.includes('❌') && userText.toLowerCase().includes('no'))) {
      return { type: 'RESET_BOOKING' };
    }
    
    if (userText.includes('start_yes') || userText.includes('✅')) {
      return { type: 'START_BOOKING' };
    }
    
    if (userText.includes('start_no') || userText.includes('❌')) {
      return { type: 'CANCEL_BOOKING' };
    }
    
    if (userText.includes('species_dog') || userText.includes('🐕')) {
      return { type: 'PROVIDE_SPECIES', species: PetSpecies.DOG };
    }
    
    if (userText.includes('species_cat') || userText.includes('🐱')) {
      return { type: 'PROVIDE_SPECIES', species: PetSpecies.CAT };
    }
    
    if (userText.includes('gender_male') || userText.includes('♂')) {
      return { type: 'PROVIDE_GENDER', gender: PetGender.MALE };
    }
    
    if (userText.includes('gender_female') || userText.includes('♀')) {
      return { type: 'PROVIDE_GENDER', gender: PetGender.FEMALE };
    }
    
    // Handle date selection
    if (userText.startsWith('date_')) {
      const dateInfo = this.extractDate(userText);
      if (dateInfo?.date) {
        return { type: 'PROVIDE_DATE', date: dateInfo.date };
      }
    }
    
    // Handle slot selection
    if (userText.startsWith('slot_')) {
      const timeInfo = this.extractTime(userText);
      if (timeInfo?.time) {
        return { type: 'PROVIDE_TIME', time: timeInfo.time };
      }
    }
    
    return null;
  }

  private async applyEventToSession(
    session: BookingSession,
    event: BookingEvent,
    userText: string
  ): Promise<void> {
    switch (event.type) {
      case 'PROVIDE_PET_NAME':
        session.petName = event.petName;
        break;
      case 'PROVIDE_SPECIES':
        session.species = event.species;
        break;
      case 'PROVIDE_GENDER':
        session.gender = event.gender;
        break;
      case 'PROVIDE_SERVICE':
        session.service = event.service;
        break;
      case 'PROVIDE_DATE':
        session.date = event.date;
        break;
      case 'PROVIDE_TIME':
        session.time = event.time;
        // Also save the slot information if this came from a slot selection
        if (userText.startsWith('slot_')) {
          session.slot = userText.split('|')[0]; // Save the slot ID part
          
          // Extract consultant information from the slot
          const slotParts = userText.split('|')[0].split('_');
          if (slotParts.length >= 4) {
            session.consultantId = slotParts[3];
          }
          
          // Extract consultant name from the title part
          const titlePart = userText.split('|')[1];
          if (titlePart) {
            // Extract "with Consultant Name" from the title
            const consultantMatch = titlePart.match(/with\s+(.+)$/i);
            if (consultantMatch) {
              session.consultant = consultantMatch[1].trim();
            }
          }
        }
        break;
      case 'CONFIRM_BOOKING':
        session.bookingComplete = true;
        break;
      case 'RESET_BOOKING':
        // Reset all fields except petName
        session.species = null;
        session.gender = null;
        session.service = null;
        session.date = null;
        session.time = null;
        session.slot = null;
        session.consultantId = null;
        session.consultant = null;
        session.bookingComplete = false;
        break;
      case 'CANCEL_BOOKING':
        session.bookingComplete = true;
        break;
    }
  }

  private async buildDecisionFromState(session: BookingSession, userText: string): Promise<AiDecision> {
    const state = session.stateValue || 'idle';
    
    this.logger.debug(`💬 Building decision for state: ${state}`);

    switch (state) {
      case 'idle':
      case 'confirmingBooking':
        return this.buildStartStepDecision(session);
      
      case 'collectingPetName':
        return this.buildPetNameStepDecision(session);
      
      case 'collectingSpecies':
        return this.buildSpeciesStepDecision(session);
      
      case 'collectingGender':
        return this.buildGenderStepDecision(session);
      
      case 'collectingService':
        return this.buildServiceStepDecision(session);
      
      case 'collectingDate':
        return await this.buildDateStepDecision(session);
      
      case 'collectingTime':
        return await this.buildTimeStepDecision(session);
      
      case 'confirmingDetails':
        return this.buildConfirmStepDecision(session);
      
      case 'completed':
        return this.buildCompletedDecision(session);
      
      case 'cancelled':
        return this.buildCancelledDecision(session);
      
      case 'interrupted':
        return await this.buildInterruptedDecision(session, userText);
      
      case 'errored':
        return this.createErrorResponse('state_machine_error');
      
      default:
        return this.createErrorResponse('unknown_state');
    }
  }

  // ========== DECISION BUILDERS ==========

  private buildStartStepDecision(session: BookingSession): AiDecision {
    const interactiveList = {
      headerText: `Book an Appointment`,
      bodyText: `I'd be happy to help you book an appointment at The Ark Animal Clinic! Would you like to proceed with booking?`,
      footerText: 'Select an option to continue',
      buttonText: 'Start Booking',
      interactiveType: 'button' as const,
      buttons: [
        { type: 'reply' as const, reply: { id: 'start_yes', title: '✅ Yes, Book Appointment' } },
        { type: 'reply' as const, reply: { id: 'start_no', title: '❌ No, Cancel' } },
      ],
      sections: [],
    };

    return {
      answer: interactiveList.bodyText,
      confidence: 0.95,
      reason: 'awaiting_booking_confirmation',
      mode: 'booking',
      bookingDetails: this.mapSessionToBookingDetails(session),
      interactiveList,
    };
  }

  private buildPetNameStepDecision(session: BookingSession): AiDecision {
    return {
      answer: session.petName ? 
        `Great! ${session.petName} is a lovely name. Now let's find out what type of pet ${session.petName} is.` :
        "Please tell me your pet's name.",
      confidence: session.petName ? 0.95 : 0.9,
      reason: session.petName ? 'pet_name_received' : 'awaiting_pet_name',
      mode: 'booking',
      bookingDetails: this.mapSessionToBookingDetails(session),
      interactiveList: null,
    };
  }

  private buildSpeciesStepDecision(session: BookingSession): AiDecision {
    const displayPetName = session.petName || 'your pet';
    
    const interactiveList = {
      headerText: `Pet Type for ${displayPetName}`,
      bodyText: `What type of pet is ${displayPetName}?`,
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
      reason: 'awaiting_species_selection',
      mode: 'booking',
      bookingDetails: this.mapSessionToBookingDetails(session),
      interactiveList,
    };
  }

  private buildGenderStepDecision(session: BookingSession): AiDecision {
    const displayPetName = session.petName || 'your pet';
    const species = session.species ? session.species.toLowerCase() : 'pet';
    
    const interactiveList = {
      headerText: `Pet Gender for ${displayPetName}`,
      bodyText: `What is ${displayPetName}'s gender?`,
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
      reason: 'awaiting_gender_selection',
      mode: 'booking',
      bookingDetails: this.mapSessionToBookingDetails(session),
      interactiveList,
    };
  }

  private buildServiceStepDecision(session: BookingSession): AiDecision {
    const services = [
      'Check-up',
      'Vaccination', 
      'Grooming',
      'Dental',
      'Surgery',
    ];

    const interactiveList = {
      headerText: `Services for ${session.petName || 'your pet'}`,
      bodyText: `Please select a service for ${session.petName || 'your pet'}:`,
      footerText: 'Tap to select a service',
      buttonText: 'Choose Service',
      interactiveType: 'list' as const,
      sections: [
        {
          title: 'Available Services',
          rows: services.map((service, index) => ({
            id: `service_${index}`,
            title: service,
            description: `Book ${service.toLowerCase()} for ${session.petName || 'your pet'}`,
          })),
        },
      ],
    };

    return {
      answer: interactiveList.bodyText,
      confidence: 0.9,
      reason: 'awaiting_service_selection',
      mode: 'booking',
      bookingDetails: this.mapSessionToBookingDetails(session),
      interactiveList,
    };
  }

  private async buildDateStepDecision(session: BookingSession): Promise<AiDecision> {
    const slots = await this.slotService.getNextDaysSlots(5);
    const availableSlots = slots.filter((slot) => slot.consultantSlots.some((cs) => cs.times.length > 0));

    if (availableSlots.length === 0) {
      return {
        answer: 'No slots available for the next 5 days. Please call +971 4 388 7688 to schedule.',
        confidence: 0.9,
        reason: 'no_available_slots',
        mode: 'booking',
        bookingDetails: this.mapSessionToBookingDetails(session),
        interactiveList: null,
      };
    }

    // Show dates with consultant names instead of full slots
    const interactiveList = this.createDatesWithConsultantsList(availableSlots, session.petName || undefined);
    if (!interactiveList) {
      return {
        answer: 'Unable to fetch available dates. Please call +971 4 388 7688 to schedule.',
        confidence: 0.7,
        reason: 'date_fetch_error',
        mode: 'booking',
        bookingDetails: this.mapSessionToBookingDetails(session),
        interactiveList: null,
      };
    }

    return {
      answer: interactiveList.bodyText,
      confidence: 0.9,
      reason: 'awaiting_date_selection',
      mode: 'booking',
      bookingDetails: this.mapSessionToBookingDetails(session),
      interactiveList,
    };
  }

  private async buildTimeStepDecision(session: BookingSession): Promise<AiDecision> {
    if (!session.date) {
      return {
        answer: 'Please select a date first.',
        confidence: 0.9,
        reason: 'missing_date',
        mode: 'booking',
        bookingDetails: this.mapSessionToBookingDetails({ ...session, date: undefined }),
        interactiveList: await this.getFallbackDateList(session),
      };
    }

    const slots = await this.slotService.getNextDaysSlots(5);
    const availableSlots = slots.filter((slot) => slot.consultantSlots.some((cs) => cs.times.length > 0));
    
    // Show time slots for the selected date
    const interactiveList = this.createTimeSlotsList(availableSlots, session.date, session.petName || undefined);
    if (!interactiveList) {
      return {
        answer: `No slots available on ${session.date}. Would you like to choose another date?`,
        confidence: 0.9,
        reason: 'no_slots_for_date',
        mode: 'booking',
        bookingDetails: this.mapSessionToBookingDetails({ ...session, date: undefined }),
        interactiveList: await this.getFallbackDateList(session),
      };
    }

    return {
      answer: interactiveList.bodyText,
      confidence: 0.9,
      reason: 'awaiting_time_selection',
      mode: 'booking',
      bookingDetails: this.mapSessionToBookingDetails(session),
      interactiveList,
    };
  }

  private buildConfirmStepDecision(session: BookingSession): AiDecision {
    const petName = session.petName || 'your pet';
    const serviceName = session.service || 'appointment';
    const formattedDate = session.date ? this.formatDateForUserDisplay(session.date) : 'unknown date';
    const formattedTime = session.time ? this.formatTimeForUserDisplay(session.time) : 'unknown time';
    const doctorInfo = session.consultant ? ` with ${session.consultant}` : '';

    const interactiveList = {
      headerText: `Confirm Appointment for ${petName}`,
      bodyText: `Please confirm ${petName}'s ${serviceName} appointment on ${formattedDate} at ${formattedTime}${doctorInfo}:`,
      footerText: 'Select an option to proceed',
      buttonText: 'Confirm Booking',
      interactiveType: 'button' as const,
      buttons: [
        { type: 'reply' as const, reply: { id: 'confirm_yes', title: '✅ Yes, Confirm Booking' } },
        { type: 'reply' as const, reply: { id: 'confirm_no', title: '❌ No, Make Changes' } },
      ],
      sections: [],
    };

    return {
      answer: interactiveList.bodyText,
      confidence: 0.9,
      reason: 'awaiting_booking_confirmation',
      mode: 'booking',
      bookingDetails: this.mapSessionToBookingDetails(session),
      interactiveList,
    };
  }

  private buildCompletedDecision(session: BookingSession): AiDecision {
    const petName = session.petName || 'your pet';
    const serviceName = session.service || 'appointment';
    const formattedDate = session.date ? this.formatDateForUserDisplay(session.date) : 'unknown date';
    const formattedTime = session.time ? this.formatTimeForUserDisplay(session.time) : 'unknown time';
    const doctorName = session.consultant || 'our veterinary team';

    return {
      answer: `🎉 Wonderful! Your ${serviceName} appointment for ${petName} on ${formattedDate} at ${formattedTime} has been successfully booked!

We're excited to see ${petName}.
👨‍⚕️ ${doctorName} will be ready to help!

Our team will contact you soon.
📍 The Ark Animal Clinic - Binghatti Pearls Building, Shop 5, Nad Hessa, Dubai Silicon Oasis
Emergency: +971 50 853 6277 | Clinic: +971 4 388 7688`,
      confidence: 1.0,
      reason: 'booking_completed',
      mode: 'booking',
      bookingDetails: this.mapSessionToBookingDetails(session),
      interactiveList: null,
    };
  }

  private buildCancelledDecision(session: BookingSession): AiDecision {
    return {
      answer: "No problem! If you change your mind, I'm here to help you book an appointment anytime.",
      confidence: 0.9,
      reason: 'booking_cancelled',
      mode: 'assistant',
      bookingDetails: null,
      interactiveList: null,
    };
  }

  private async buildInterruptedDecision(session: BookingSession, userText: string): Promise<AiDecision> {
    // Use AI to handle the interruption naturally
    const context = this.buildContextFromSession(session);
    const aiResponse = await this.aiService.decideReply(userText, context, session.step);

    return {
      answer: aiResponse.decision.answer,
      confidence: aiResponse.decision.confidence,
      reason: 'interruption_handled',
      mode: 'assistant',
      bookingDetails: this.mapSessionToBookingDetails(session),
      interactiveList: null,
    };
  }

  // ========== CORE HELPER METHODS ==========

  private async getActiveSession(contactId: string, conversationId: string, sessionId?: string): Promise<BookingSession | null> {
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
    }) as Promise<BookingSession | null>;
  }

  private async createNewSession(contactId: string, conversationId: string): Promise<BookingSession> {
    return this.prisma.bookingSession.create({
      data: {
        contactId,
        conversationId: conversationId || null, // Fix the type incompatibility
        step: 'petName', // Changed from 'start' to 'petName' to match BookingStep enum
        askedQuestions: [],
        expiresAt: DateUtil.addHours(new Date(), this.SESSION_EXPIRY_HOURS),
        bookingComplete: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    }) as unknown as Promise<BookingSession>;
  }

  private async saveSessionState(session: BookingSession): Promise<void> {
    await this.prisma.bookingSession.update({
      where: { id: session.id },
      data: {
        step: session.step,
        petName: session.petName,
        species: session.species ? session.species.toString().toUpperCase() as any : null,
        gender: session.gender ? session.gender.toString().toUpperCase() as any : null,
        service: session.service,
        date: session.date,
        time: session.time,
        bookingComplete: session.bookingComplete,
        slot: session.slot,
        appointmentId: session.appointmentId,
        status: session.status,
        // Remove stateContext as it's not in the Prisma schema
        updatedAt: new Date(),
      },
    });
  }

  private mapSessionToBookingDetails(session: BookingSession): AiDecision['bookingDetails'] {
    return {
      id: session.id,
      contactId: session.contactId,
      conversationId: session.conversationId,
      step: session.step,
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
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      expiresAt: session.expiresAt,
      slot: session.slot,
      appointmentId: session.appointmentId,
      status: session.status,
    };
  }

  private buildContextFromSession(session: BookingSession): string {
    let context = `User is in booking process. Current step: ${session.step}.\n`;
    context += `Current booking details: ${JSON.stringify(session)}\n`;
    return context;
  }

  // ========== EXTRACTION & VALIDATION METHODS ==========

  private async extractPetName(userText: string): Promise<string | null> {
    try {
      const aiExtraction = await this.aiService.extractPetName(userText);
      if (aiExtraction.petName && aiExtraction.confidence > 0.7) {
        const sanitized = this.sanitizePetName(aiExtraction.petName);
        if (sanitized && this.isValidPetName(sanitized)) {
          return sanitized;
        }
      }
    } catch (error) {
      this.logger.debug('AI pet name extraction failed');
    }

    // Fallback pattern matching
    const patterns = [
      /(?:my|the) (?:pet|dog|cat)(?:'s name)? (?:is|called)?\s+([a-zA-Z][a-zA-Z\s]{1,20})/i,
      /(?:name is|called)\s+([a-zA-Z][a-zA-Z\s]{1,20})/i,
      /^([a-zA-Z]{2,20})$/i
    ];

    for (const pattern of patterns) {
      const match = userText.match(pattern);
      if (match && match[1]) {
        const name = this.sanitizePetName(match[1].trim());
        if (name && this.isValidPetName(name)) {
          return name;
        }
      }
    }

    return null;
  }

  private extractSpecies(userText: string): PetSpecies | null {
    const lowerText = userText.toLowerCase();
    if (userText.includes('🐕') || userText.includes('species_dog') || lowerText.includes('dog')) {
      return PetSpecies.DOG;
    }
    if (userText.includes('🐱') || userText.includes('species_cat') || lowerText.includes('cat')) {
      return PetSpecies.CAT;
    }
    return null;
  }

  private extractGender(userText: string): PetGender | null {
    const lowerText = userText.toLowerCase();
    if (userText.includes('♂') || userText.includes('gender_male') || lowerText.includes('male')) {
      return PetGender.MALE;
    }
    if (userText.includes('♀') || userText.includes('gender_female') || lowerText.includes('female')) {
      return PetGender.FEMALE;
    }
    return null;
  }

  private extractService(userText: string): string | null {
    const services = [
      'check-up', 'vaccination', 'grooming', 'dental', 'surgery'
    ];
    const lowerText = userText.toLowerCase();
    return services.find(service => lowerText.includes(service)) || null;
  }

  private extractDate(userText: string): { date?: string } | null {
    // First check if this is a date selection from interactive list (format: "date_YYYY-MM-DD")
    const dateMatch = userText.match(/^date_(\d{4}-\d{2}-\d{2})/);
    if (dateMatch) {
      return { date: dateMatch[1] };
    }
    
    // Then check for regular date formats
    const dateRegexMatch = userText.match(/\b(202[0-9]-\d{2}-\d{2}|tomorrow)\b/i);
    if (dateRegexMatch) {
      if (dateRegexMatch[0].toLowerCase() === 'tomorrow') {
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        return { date: DateUtil.formatDate(tomorrow) };
      }
      return { date: dateRegexMatch[0] };
    }
    return null;
  }

  private extractTime(userText: string): { time?: string } | null {
    // First check if this is a slot selection from interactive list (format: "slot_YYYY-MM-DD_HH:MM:SS_consultantId|Title")
    const slotMatch = userText.match(/^slot_\d{4}-\d{2}-\d{2}_(\d{2}:\d{2}:\d{2})_/);
    if (slotMatch) {
      // Extract hours and minutes only (HH:MM)
      const [hours, minutes] = slotMatch[1].split(':');
      return { time: `${hours}:${minutes}` };
    }
    
    // Also check for slot selection with HH:MM format (format: "slot_YYYY-MM-DD_HH:MM_consultantId|Title")
    const slotMatch2 = userText.match(/^slot_\d{4}-\d{2}-\d{2}_(\d{2}:\d{2})_/);
    if (slotMatch2) {
      return { time: slotMatch2[1] };
    }
    
    // Then check for regular time formats
    const timeMatch = userText.match(/\b(\d{1,2}:\d{2}\s*(?:am|pm)?)\b/i);
    if (timeMatch) {
      return { time: this.normalizeTime(timeMatch[0]) };
    }
    return null;
  }

  private isButtonReply(text: string): boolean {
    return text.includes('✅') || text.includes('❌') || text.includes('🐕') || 
           text.includes('🐱') || text.includes('♂') || text.includes('♀') ||
           text.includes('start_') || text.includes('species_') || 
           text.includes('gender_') || text.includes('confirm_');
  }

  private isConfirmationPositive(text: string): boolean {
    return /\b(yes|yeah|yep|sure|ok|okay|confirm|book|proceed)\b/i.test(text);
  }

  private isConfirmationNegative(text: string): boolean {
    return /\b(no|nope|cancel|stop|abort|decline)\b/i.test(text);
  }

  private sanitizePetName(name: string): string {
    return name.replace(/[^a-zA-Z\s]/g, '').trim().substring(0, 30);
  }

  private isValidPetName(name: string): boolean {
    if (!name || name.length < 2 || name.length > 30) return false;
    const invalidTerms = ['dog', 'cat', 'male', 'female', 'yes', 'no', 'ok'];
    return !invalidTerms.includes(name.toLowerCase()) && /^[a-zA-Z\s]+$/.test(name);
  }

  private normalizeTime(time: string): string {
    return time.toUpperCase();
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
      // Handle case where timeStr might already be in HH:MM format
      if (timeStr.includes(':') && !timeStr.includes('AM') && !timeStr.includes('PM')) {
        const parts = timeStr.split(':');
        if (parts.length >= 2) {
          const hours = parseInt(parts[0], 10);
          const minutes = parseInt(parts[1], 10);
          
          if (!isNaN(hours) && !isNaN(minutes)) {
            const ampm = hours >= 12 ? 'PM' : 'AM';
            const displayHours = hours % 12 || 12;
            return `${displayHours}:${minutes.toString().padStart(2, '0')} ${ampm}`;
          }
        }
      }
      
      // Handle case where timeStr might be in HH:MM:SS format
      if (timeStr.split(':').length === 3) {
        const parts = timeStr.split(':');
        const hours = parseInt(parts[0], 10);
        const minutes = parseInt(parts[1], 10);
        
        if (!isNaN(hours) && !isNaN(minutes)) {
          const ampm = hours >= 12 ? 'PM' : 'AM';
          const displayHours = hours % 12 || 12;
          return `${displayHours}:${minutes.toString().padStart(2, '0')} ${ampm}`;
        }
      }
      
      // Handle case where timeStr might already be in 12-hour format
      if (timeStr.includes('AM') || timeStr.includes('PM')) {
        return timeStr;
      }
      
      // Fallback
      return timeStr;
    } catch (error) {
      this.logger.warn('Error formatting time for display', {
        timeStr,
        error: error.message
      });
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
        const formattedDate = d.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });

        const rows = slot.consultantSlots
          .filter((cs) => cs.times.length > 0)
          .flatMap((cs) =>
            cs.times.map((time) => ({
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

  /** Create a list of dates with consultant names only */
  private createDatesWithConsultantsList(
    slots: SlotAvailability[],
    petName?: string | null
  ): AiDecision['interactiveList'] | null {
    if (!slots || slots.length === 0) return null;

    const pet = petName ? ` for ${petName}` : '';
    const headerText = `Available Dates${pet}`;
    const bodyText = `Please select a date to see available time slots${pet}:`;
    const footerText = 'Tap to select a date';
    const buttonText = 'Choose Date';
    const interactiveType = 'list' as const;

    // Create sections with unique dates and their consultants
    const dateSections = new Map<string, { 
      title: string; 
      rows: Array<{ id: string; title: string; description: string }> 
    }>();

    slots.forEach((slot) => {
      const d = new Date(slot.date);
      const dayName = d.toLocaleDateString('en-US', { weekday: 'long' });
      const formattedDate = d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });

      const sectionKey = `${dayName}, ${formattedDate}`;
      
      if (!dateSections.has(sectionKey)) {
        dateSections.set(sectionKey, {
          title: sectionKey,
          rows: []
        });
      }

      const section = dateSections.get(sectionKey)!;
      
      // Add unique consultants for this date
      slot.consultantSlots
        .filter((cs) => cs.times.length > 0)
        .forEach((cs) => {
          const rowId = `date_${slot.date}`;
          const existingRow = section.rows.find(row => row.id === rowId);
          
          if (!existingRow) {
            section.rows.push({
              id: rowId,
              title: formattedDate,
              description: `Consultants: ${slot.consultantSlots.map(c => c.consultant).join(', ')}`
            });
          }
        });
    });

    const sections = Array.from(dateSections.values()).filter(section => section.rows.length > 0);

    if (sections.length === 0) return null;

    return { headerText, bodyText, footerText, buttonText, sections, interactiveType };
  }

  /** Create a list of time slots for a specific date */
  private createTimeSlotsList(
    slots: SlotAvailability[],
    selectedDate: string,
    petName?: string | null
  ): AiDecision['interactiveList'] | null {
    if (!slots || slots.length === 0) return null;

    // Find slots for the selected date
    const dateSlot = slots.find(slot => slot.date === selectedDate);
    if (!dateSlot) return null;

    const pet = petName ? ` for ${petName}` : '';
    const d = new Date(selectedDate);
    const formattedDate = d.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });

    const headerText = `Available Slots on ${formattedDate}${pet}`;
    const bodyText = `Please select a time slot${pet}:`;
    const footerText = 'Tap to select a time';
    const buttonText = 'Choose Time';
    const interactiveType = 'list' as const;

    const rows = dateSlot.consultantSlots
      .filter((cs) => cs.times.length > 0)
      .flatMap((cs) =>
        cs.times.map((time) => ({
          id: `slot_${selectedDate}_${time}_${cs.consultantId}`,
          title: `${this.formatTimeForUserDisplay(time)}`,
          description: `with ${cs.consultant}`,
        }))
      );

    if (rows.length === 0) return null;

    const sections = [{
      title: formattedDate,
      rows
    }];

    return { headerText, bodyText, footerText, buttonText, sections, interactiveType };
  }

  private async getFallbackDateList(session: BookingSession): Promise<AiDecision['interactiveList'] | null> {
    const slots = await this.slotService.getNextDaysSlots(5);
    const availableSlots = slots.filter((slot) => slot.consultantSlots.some((cs) => cs.times.length > 0));
    if (availableSlots.length === 0) return null;
    return this.createInteractiveSlotsList(availableSlots, session?.petName || null);
  }

  private createErrorResponse(reason: string): AiDecision {
    return {
      answer: "I'm having trouble processing your request. Please call us at +971 4 388 7688 for assistance.",
      confidence: 0,
      reason,
      mode: 'assistant',
      bookingDetails: null,
      interactiveList: null,
    };
  }
}