export type AiMode = 'assistant' | 'booking';

export interface AiDecision {
  answer: string;
  confidence: number;
  reason: string;
  mode: AiMode;
  bookingDetails?: {
    id?: string;
    contactId?: string;
    conversationId?: string | null;
    step?: BookingStep;
    petName?: string | null;
    species?: PetSpecies | null;
    gender?: PetGender | null;
    service?: string | null;
    date?: string | null;
    time?: string | null;
    consultant?: string | null;
    consultantId?: string | null;
    note?: string | null;
    bookingComplete?: boolean;
    askedQuestions?: string[];
    createdAt?: Date;
    updatedAt?: Date;
    expiresAt?: Date | null;
    slot?: string | null;
    appointmentId?: string | null;
    status?: string | null;
  } | null;
  interactiveList?: {
    headerText?: string;
    bodyText: string;
    footerText?: string;
    buttonText?: string;
    interactiveType: 'list' | 'button';
    buttons?: Array<{
      type: 'reply';
      reply: {
        id: string;
        title: string;
      };
    }>;
    sections?: Array<{
      title: string;
      rows: Array<{
        id: string;
        title: string;
        description?: string;
      }>;
    }>;
  } | null;
}

export type Intent =
  | 'general_query'
  | 'start_booking'
  | 'reschedule'
  | 'change'
  | 'cancel'
  | 'emergency';

export type BookingStep =
  | 'petName'
  | 'species'
  | 'gender'
  | 'service'
  | 'date'
  | 'time'
  | 'confirm';

export enum PetSpecies {
  DOG = 'dog',
  CAT = 'cat',
  RABBIT = 'rabbit',
  BIRD = 'bird',
  OTHER = 'other',
}

export enum PetGender {
  MALE = 'male',
  FEMALE = 'female',
  OTHER = 'other',
}

