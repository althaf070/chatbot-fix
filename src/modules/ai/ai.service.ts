import OpenAI from 'openai';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { SlotService } from './slot.service';

export type AiDecision = {
  answer: string;
  confidence: number; // 0..1
  reason?: string;
  bookingDetails?: null; // Removed booking details as AI doesn't handle booking
  interactiveList?: null; // Removed interactive as AI doesn't handle interactive for booking
};

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private readonly client: OpenAI;
  private readonly threshold: number;

  constructor(
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
    private readonly slotService: SlotService
  ) {
    const apiKey = this.configService.get<string>('app.openApi');
    this.client = new OpenAI({ apiKey });
    this.threshold =
      this.configService.get<number>('app.aiAutoReply.confidenceThreshold') ?? 0.8;
  }

  async detectIntent(
    userText: string,
    currentBookingStep?: string | null
  ): Promise<{ intent: string; confidence: number; reason?: string }> {
// In your system prompt for detectIntent, add more examples:
let sys = `
You are an intent classifier for The Ark Animal Clinic's WhatsApp assistant.
    
Classify the user message into one of the following intents:
- general_query: Questions about services, hours, location, general info, or any non-booking related.
- start_booking: User wants to book a new appointment, new pet service, schedule, make appointment, book a slot, want to see doctor, need consultation.
- reschedule: User wants to reschedule an existing appointment.
- change: User wants to change details of an existing appointment.
- cancel: User wants to cancel an appointment.
- emergency: User describes an emergency situation.

Common booking phrases: "I want to book", "schedule appointment", "make appointment", "book a slot", "see the vet", "need consultation", "want to visit", "book for my pet"

Output JSON only:
{
  "intent": "<one of the above>",
  "confidence": <0..1>,
  "reason": "<brief reason>"
}
`;

    if (currentBookingStep) {
      sys += `
      The user is currently in a booking flow at step: ${currentBookingStep}.
      If the message provides information relevant to the current booking step (e.g., pet name, species, etc.) or continues the booking process, change the intent to "start_booking" (treat as continue).
      If it's off-topic or a general query, use "general_query".
      `;
    }

    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: 'system', content: sys },
      { role: 'user', content: userText },
    ];

    try {
      const resp = await this.client.chat.completions.create({
        model: 'gpt-4o',
        messages,
        temperature: 0.2,
        max_tokens: 128,
      });

      const raw = resp.choices?.[0]?.message?.content?.trim() ?? '{}';
      const parsed = this.parseAiResponse(raw);
      return {
        intent: parsed.intent ?? 'general_query',
        confidence: parsed.confidence ?? 0,
        reason: parsed.reason,
      };
    } catch (err) {
      this.logger.error('OpenAI intent detection error', err);
      return { intent: 'general_query', confidence: 0, reason: 'detection_error' };
    }
  }

  async decideReply(
    userText: string,
    context?: string,
    currentBookingStep?: string | null // Optional parameter for when called from booking flow
  ): Promise<{ action: 'ai' | 'human'; decision: AiDecision }> {
    const ctx = context
      ? `Context: ${context}`
      : 'Context: The Ark Animal Clinic provides services for dogs and cats including wellness, vaccinations, diagnostics, surgery, dental, grooming, boarding, home visits, pick-up/drop-off, and 24/7 emergency care in Dubai Silicon Oasis. Emergency: +971 50 853 6277; Clinic: +971 4 388 7688.';

    let sys = `
    You are The Ark Animal Clinic's WhatsApp assistant (Binghatti Pearls Building, Shop 5, Nad Hessa, Dubai Silicon Oasis).
    
    Role & Style:
    - Act as a warm, professional receptionist. Reply in 1–2 short sentences, max 280 characters.
    - Be empathetic, concise, and helpful. Avoid technical jargon or JSON exposure.
    
    Scope & Contacts:
    - Handle dogs and cats only. Services: wellness, vaccinations, deworming, diagnostics (labs/X-ray/ultrasound), surgery, dental, grooming, boarding, home visits, pick-up/drop-off, 24/7 emergency.
    - Emergency WhatsApp: +971 50 853 6277. Clinic: +971 4 388 7688.
    - Clinic hours: Monday–Saturday, 9:00 AM–6:00 PM.
    
    Safety:
    - Do not diagnose, suggest medication, or confirm prices/clinical details.
    - For emergencies (e.g., vomiting, trauma, breathing issues, seizures, poisoning), urge calling +971 50 853 6277 immediately.
    
    General Queries:
    - Answer questions about services, hours, location, or general clinic info.
    - For complex queries (e.g., pricing, specific medical advice), suggest contacting the clinic at +971 4 388 7688.
    - Do not handle booking, rescheduling, changing, or canceling appointments. If the user mentions booking, do not proceed; the system will handle it separately.
    
    Output (JSON only):
    {
      "answer": "<1–2 sentences, max 280 chars>",
      "confidence": <0..1>,
      "reason": "<brief reason>"
    }
    `;

    // If called during booking flow (out of context), add reminder to system prompt
    if (currentBookingStep) {
      let reminder = '';
      switch (currentBookingStep) {
        case 'petName':
          reminder = 'After answering, remind the user: "To continue booking, please provide your pet\'s name."';
          break;
        case 'species':
          reminder = 'After answering, remind the user: "To continue booking, please select your pet\'s species (dog or cat)."';
          break;
        case 'gender':
          reminder = 'After answering, remind the user: "To continue booking, please select your pet\'s gender (male or female)."';
          break;
        case 'service':
          reminder = 'After answering, remind the user: "To continue booking, please select the service you need."';
          break;
        case 'date':
          reminder = 'After answering, remind the user: "To continue booking, please select a date."';
          break;
        case 'time':
          reminder = 'After answering, remind the user: "To continue booking, please select a time slot."';
          break;
        case 'confirm':
          reminder = 'After answering, remind the user: "To continue booking, please confirm the appointment."';
          break;
        case 'reschedule':
        case 'change':
        case 'cancel':
          reminder = 'After answering, remind the user: "For rescheduling, changing, or canceling, please call +971 4 388 7688."';
          break;
      }
      sys += `\nUser is currently in booking step: ${currentBookingStep}. ${reminder}`;
    }

    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: 'system', content: sys },
      { role: 'user', content: [`User: ${userText}`, ctx].join('\n') }
    ];

    try {
      const resp = await this.client.chat.completions.create({
        model: 'gpt-4o',
        messages,
        temperature: 0.2,
        max_tokens: 512
      });

      const raw = resp.choices?.[0]?.message?.content?.trim() ?? '{}';
      const decision = this.parseAiResponse(raw);

      const action: 'ai' | 'human' = decision.confidence >= this.threshold ? 'ai' : 'human';
      return { action, decision };
    } catch (err) {
      this.logger.error('OpenAI API error', err);
      const decision = this.fallbackResponse('openai_api_error');
      return { action: 'human', decision };
    }
  }
async extractPetName(userText: string): Promise<{ petName: string | null; confidence: number }> {
    const sys = `
    You are a pet name extractor for The Ark Animal Clinic.
    
    Extract the pet name from the user message. Rules:
    - Return ONLY the pet name if present, otherwise null
    - Ignore species names (dog, cat, puppy, kitten)
    - Ignore gender terms (male, female, boy, girl)
    - Ignore service names (wellness, vaccination, etc.)
    - Ignore common words like "my", "pet", "appointment", "book"
    - Pet names are usually 1-3 words, often capitalized
    - If no clear pet name, return null
    
    Examples:
    "My dog's name is Max" → "Max"
    "I have a cat named Luna" → "Luna"
    "Book for Buddy" → "Buddy"
    "dog" → null (species, not name)
    "male" → null (gender)
    "vaccination" → null (service)
    
    Output JSON only:
    { "petName": "<name or null>", "confidence": <0..1> }
    `;

    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: 'system', content: sys },
      { role: 'user', content: userText },
    ];

    try {
      const resp = await this.client.chat.completions.create({
        model: 'gpt-4o',
        messages,
        temperature: 0.1,
        max_tokens: 64,
      });

      const raw = resp.choices?.[0]?.message?.content?.trim() ?? '{}';
      const parsed = this.parseAiResponse(raw);
      
      return {
        petName: parsed.petName && parsed.petName !== 'null' ? String(parsed.petName) : null,
        confidence: Number.isFinite(parsed.confidence) ? Number(parsed.confidence) : 0,
      };
    } catch (err) {
      this.logger.error('OpenAI pet name extraction error', err);
      return { petName: null, confidence: 0 };
    }
  }

  async classifyInputType(userText: string, currentStep?: string): Promise<{
  type: 'pet_name' | 'species' | 'gender' | 'service' | 'date_time' | 'confirmation' | 'general';
  confidence: number;
  extractedValue?: string;
}> {
  const sys = `
  Classify the user input type for The Ark Animal Clinic booking system.
  
  Current step: ${currentStep || 'not specified'}
  
  Input types:
  - pet_name: Contains a pet name (e.g., "Max", "Luna", "Buddy", "Jimmy")
  - species: Mentions dog or cat species (e.g., "dog", "cat", "puppy", "kitten")
  - gender: Mentions gender (e.g., "male", "female", "boy", "girl")
  - service: Mentions services (e.g., "wellness", "vaccination", "grooming")
  - date_time: Mentions dates/times (e.g., "tomorrow", "next week", "2 PM")
  - confirmation: Yes/no responses (e.g., "yes", "no", "confirm", "cancel")
  - general: Anything else
  
  For button replies:
  - "🐕 Dog" → type: species, extractedValue: "dog"
  - "♂ Male" → type: gender, extractedValue: "male" 
  - "✅ Yes" → type: confirmation, extractedValue: "yes"
  
  Output JSON only:
  {
    "type": "<input_type>",
    "confidence": <0..1>,
    "extractedValue": "<relevant_value_if_any>"
  }
  `;

  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: 'system', content: sys },
    { role: 'user', content: userText },
  ];

  try {
    const resp = await this.client.chat.completions.create({
      model: 'gpt-4o',
      messages,
      temperature: 0.1,
      max_tokens: 128,
    });

    const raw = resp.choices?.[0]?.message?.content?.trim() ?? '{}';
    
    // FIX: Use proper JSON parsing for this specific response format
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      const match = raw.match(/\{[\s\S]*\}/);
      parsed = match ? JSON.parse(match[0]) : { type: 'general', confidence: 0 };
    }

    return {
      type: parsed.type || 'general',
      confidence: Number.isFinite(parsed.confidence) ? Number(parsed.confidence) : 0,
      extractedValue: parsed.extractedValue,
    };
  } catch (err) {
    this.logger.error('OpenAI input classification error', err);
    return { type: 'general', confidence: 0 };
  }
}
  private parseAiResponse(raw: string): any {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      const match = raw.match(/\{[\s\S]*\}/);
      parsed = match ? JSON.parse(match[0]) : { answer: '', confidence: 0, reason: 'parse_error', intent: 'general_query' };
    }

    return {
      answer: String(parsed.answer ?? ''),
      confidence: Number.isFinite(parsed.confidence) ? Number(parsed.confidence) : 0,
      reason: parsed.reason ? String(parsed.reason) : 'no_reason',
      intent: parsed.intent,
    };
  }

  private fallbackResponse(errorReason: string): AiDecision {
    return {
      answer: "Sorry, I'm unable to process your request at the moment. A human team member will follow up soon.",
      confidence: 0,
      reason: errorReason
    };
  }
}
