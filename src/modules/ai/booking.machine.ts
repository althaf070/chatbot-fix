import { PetGender, PetSpecies } from "./types";
import { createMachine, assign, StateValue } from 'xstate';
interface BookingContext {
  sessionId?: string;
  contactId: string;
  conversationId: string;
  petName?: string;
  species?: PetSpecies;
  gender?: PetGender;
  service?: string;
  date?: string;
  time?: string;
  consultant?: string;
  consultantId?: string;
  note?: string;
  bookingComplete: boolean;
  askedQuestions: any[];
  expiresAt: Date;
  lastUserInput?: string;
  error?: string;
}

// Booking state machine
const bookingMachine = createMachine({
  id: 'booking',
  initial: 'idle',
  context: {
    contactId: '',
    conversationId: '',
    bookingComplete: false,
    askedQuestions: [],
    expiresAt: new Date(),
  } as BookingContext,
  states: {
    idle: {
      on: {
        START_BOOKING: 'confirmingBooking',
      },
    },
    confirmingBooking: {
      on: {
        CONFIRM_BOOKING: 'collectingPetName',
        CANCEL_BOOKING: 'cancelled',
        PROVIDE_PET_NAME: {
          target: 'collectingSpecies',
          actions: assign({
            petName: (_, event: any) => event.petName,
          }),
        },
      },
    },
    collectingPetName: {
      on: {
        PROVIDE_PET_NAME: {
          target: 'collectingSpecies',
          actions: assign({
            petName: (_, event: any) => event.petName,
          }),
        },
        CANCEL_BOOKING: 'cancelled',
        HANDLE_INTERRUPTION: 'interrupted',
      },
    },
    collectingSpecies: {
      on: {
        PROVIDE_SPECIES: {
          target: 'collectingGender',
          actions: assign({
            species: (_, event: any) => event.species,
          }),
        },
        CANCEL_BOOKING: 'cancelled',
        HANDLE_INTERRUPTION: 'interrupted',
      },
    },
    collectingGender: {
      on: {
        PROVIDE_GENDER: {
          target: 'collectingService',
          actions: assign({
            gender: (_, event: any) => event.gender,
          }),
        },
        CANCEL_BOOKING: 'cancelled',
        HANDLE_INTERRUPTION: 'interrupted',
      },
    },
    collectingService: {
      on: {
        PROVIDE_SERVICE: {
          target: 'collectingDate',
          actions: assign({
            service: (_, event: any) => event.service,
          }),
        },
        CANCEL_BOOKING: 'cancelled',
        HANDLE_INTERRUPTION: 'interrupted',
      },
    },
    collectingDate: {
      on: {
        PROVIDE_DATE: {
          target: 'collectingTime',
          actions: assign({
            date: (_, event: any) => event.date,
          }),
        },
        CANCEL_BOOKING: 'cancelled',
        HANDLE_INTERRUPTION: 'interrupted',
      },
    },
    collectingTime: {
      on: {
        PROVIDE_TIME: {
          target: 'confirmingDetails',
          actions: assign({
            time: (_, event: any) => event.time,
          }),
        },
        CANCEL_BOOKING: 'cancelled',
        HANDLE_INTERRUPTION: 'interrupted',
      },
    },
    confirmingDetails: {
      on: {
        CONFIRM_BOOKING: {
          target: 'completed',
          actions: assign({
            bookingComplete: () => true,
          }),
        },
        CANCEL_BOOKING: 'cancelled',
        RESET_BOOKING: 'collectingPetName',
        HANDLE_INTERRUPTION: 'interrupted',
      },
    },
    interrupted: {
      on: {
        START_BOOKING: 'confirmingBooking',
        PROVIDE_PET_NAME: 'collectingSpecies',
        PROVIDE_SPECIES: 'collectingGender',
        PROVIDE_GENDER: 'collectingService',
        PROVIDE_SERVICE: 'collectingDate',
        PROVIDE_DATE: 'collectingTime',
        PROVIDE_TIME: 'confirmingDetails',
      },
    },
    completed: {
      type: 'final' as const,
    },
    cancelled: {
      type: 'final' as const,
    },
    errored: {
      on: {
        RESET_BOOKING: 'idle',
      },
    },
  },
});