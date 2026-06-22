/**
 * types.ts
 *
 * Request and response types for the Tavus API proxy calls. Mirrors the
 * shapes used by the api/_lib/handlers/ functions.
 *
 * Tavus docs: https://docs.tavus.io/api-reference
 */

export interface CreateConversationRequest {
  persona_id: string;
  replica_id?: string;
  conversation_name?: string;
  conversational_context?: string;
  properties?: {
    max_call_duration?: number;
    participant_left_timeout?: number;
    enable_recording?: boolean;
    enable_closed_captions?: boolean;
    language?: string;
  };
}

export interface CreateConversationResponse {
  conversation_id: string;
  conversation_name: string;
  conversation_url: string;
  status: string;
  created_at: string;
}

export interface EndConversationRequest {
  conversation_id: string;
}

export interface EndConversationResponse {
  status: string;
}
