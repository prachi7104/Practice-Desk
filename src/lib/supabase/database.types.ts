export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      chunks: {
        Row: {
          bytes: number | null
          document_id: string
          firm_id: string
          generation: number
          kind: string
          line_end: number
          line_start: number
          page_no: number
          search: unknown
          section: string | null
          seq: number
          text: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          bytes?: never
          document_id: string
          firm_id: string
          generation: number
          kind?: string
          line_end: number
          line_start: number
          page_no: number
          search?: never
          section?: string | null
          seq: number
          text: string
          workspace_id: string
        }
        Update: {
          bytes?: never
          document_id?: string
          firm_id?: string
          generation?: number
          kind?: string
          line_end?: number
          line_start?: number
          page_no?: number
          search?: never
          section?: string | null
          seq?: number
          text?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chunks_document_id_generation_page_no_fkey"
            columns: ["document_id", "generation", "page_no"]
            isOneToOne: false
            referencedRelation: "document_pages"
            referencedColumns: ["document_id", "generation", "page_no"]
          },
          {
            foreignKeyName: "chunks_firm_id_workspace_id_document_id_fkey"
            columns: ["firm_id", "workspace_id", "document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["firm_id", "workspace_id", "id"]
          },
        ]
      }
      document_pages: {
        Row: {
          bytes: number | null
          content: NonNullable<Json>
          created_at: string
          document_id: string
          extractor: string
          firm_id: string
          generation: number
          height: number
          method: string
          page_no: number
          rotation: number
          warnings: NonNullable<Json>
          width: number
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          bytes?: never
          content: NonNullable<Json>
          created_at?: string
          document_id: string
          extractor: string
          firm_id: string
          generation: number
          height: number
          method: string
          page_no: number
          rotation?: number
          warnings?: NonNullable<Json>
          width: number
          workspace_id: string
        }
        Update: {
          bytes?: never
          content?: NonNullable<Json>
          created_at?: string
          document_id?: string
          extractor?: string
          firm_id?: string
          generation?: number
          height?: number
          method?: string
          page_no?: number
          rotation?: number
          warnings?: NonNullable<Json>
          width?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_pages_firm_id_workspace_id_document_id_fkey"
            columns: ["firm_id", "workspace_id", "document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["firm_id", "workspace_id", "id"]
          },
        ]
      }
      documents: {
        Row: {
          attempts: number
          created_at: string
          doc_type: string | null
          error_code: string | null
          error_page: number | null
          failed_stage: Database["public"]["Enums"]["processing_stage"] | null
          filename: string
          firm_id: string
          id: string
          index_generation: number
          media_type: string
          next_attempt_at: string | null
          page_count: number | null
          pages_done: number
          ready_at: string | null
          refreshing: boolean
          review_count: number
          sha256: string
          size_bytes: number
          stage: Database["public"]["Enums"]["processing_stage"] | null
          started_at: string | null
          status: Database["public"]["Enums"]["document_status"]
          storage_path: string
          updated_at: string
          uploaded_by: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          doc_type?: string | null
          error_code?: string | null
          error_page?: number | null
          failed_stage?: Database["public"]["Enums"]["processing_stage"] | null
          filename: string
          firm_id: string
          id?: string
          index_generation?: number
          media_type: string
          next_attempt_at?: string | null
          page_count?: number | null
          pages_done?: number
          ready_at?: string | null
          refreshing?: boolean
          review_count?: number
          sha256: string
          size_bytes: number
          stage?: Database["public"]["Enums"]["processing_stage"] | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["document_status"]
          storage_path: string
          updated_at?: string
          uploaded_by?: string | null
          workspace_id: string
        }
        Update: {
          attempts?: number
          created_at?: string
          doc_type?: string | null
          error_code?: string | null
          error_page?: number | null
          failed_stage?: Database["public"]["Enums"]["processing_stage"] | null
          filename?: string
          firm_id?: string
          id?: string
          index_generation?: number
          media_type?: string
          next_attempt_at?: string | null
          page_count?: number | null
          pages_done?: number
          ready_at?: string | null
          refreshing?: boolean
          review_count?: number
          sha256?: string
          size_bytes?: number
          stage?: Database["public"]["Enums"]["processing_stage"] | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["document_status"]
          storage_path?: string
          updated_at?: string
          uploaded_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "documents_firm_id_workspace_id_fkey"
            columns: ["firm_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["firm_id", "id"]
          },
          {
            foreignKeyName: "documents_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      extractions: {
        Row: {
          bytes: number | null
          created_at: string
          data: NonNullable<Json>
          document_id: string
          firm_id: string
          generation: number
          type: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          bytes?: never
          created_at?: string
          data: NonNullable<Json>
          document_id: string
          firm_id: string
          generation: number
          type: string
          workspace_id: string
        }
        Update: {
          bytes?: never
          created_at?: string
          data?: NonNullable<Json>
          document_id?: string
          firm_id?: string
          generation?: number
          type?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "extractions_firm_id_workspace_id_document_id_fkey"
            columns: ["firm_id", "workspace_id", "document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["firm_id", "workspace_id", "id"]
          },
        ]
      }
      facts: {
        Row: {
          box: Json | null
          bytes: number | null
          document_id: string
          firm_id: string
          generation: number
          kind: string
          line_no: number | null
          name: string | null
          page_no: number
          review: boolean
          role: string
          seq: number
          value: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          box?: Json | null
          bytes?: never
          document_id: string
          firm_id: string
          generation: number
          kind: string
          line_no?: number | null
          name?: string | null
          page_no: number
          review?: boolean
          role: string
          seq: number
          value: string
          workspace_id: string
        }
        Update: {
          box?: Json | null
          bytes?: never
          document_id?: string
          firm_id?: string
          generation?: number
          kind?: string
          line_no?: number | null
          name?: string | null
          page_no?: number
          review?: boolean
          role?: string
          seq?: number
          value?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "facts_document_id_generation_page_no_fkey"
            columns: ["document_id", "generation", "page_no"]
            isOneToOne: false
            referencedRelation: "document_pages"
            referencedColumns: ["document_id", "generation", "page_no"]
          },
          {
            foreignKeyName: "facts_firm_id_workspace_id_document_id_fkey"
            columns: ["firm_id", "workspace_id", "document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["firm_id", "workspace_id", "id"]
          },
        ]
      }
      firm_memberships: {
        Row: {
          created_at: string
          firm_id: string
          role: Database["public"]["Enums"]["member_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          firm_id: string
          role: Database["public"]["Enums"]["member_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          firm_id?: string
          role?: Database["public"]["Enums"]["member_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "firm_memberships_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "firm_memberships_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      firms: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "firms_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      invites: {
        Row: {
          created_at: string
          created_by: string
          expires_at: string
          firm_id: string
          id: string
          revoked_at: string | null
          role: Database["public"]["Enums"]["member_role"]
          token_hash: string
          used_at: string | null
          used_by: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          expires_at?: string
          firm_id: string
          id?: string
          revoked_at?: string | null
          role: Database["public"]["Enums"]["member_role"]
          token_hash: string
          used_at?: string | null
          used_by?: string | null
          workspace_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string
          expires_at?: string
          firm_id?: string
          id?: string
          revoked_at?: string | null
          role?: Database["public"]["Enums"]["member_role"]
          token_hash?: string
          used_at?: string | null
          used_by?: string | null
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invites_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invites_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invites_firm_id_workspace_id_fkey"
            columns: ["firm_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["firm_id", "id"]
          },
          {
            foreignKeyName: "invites_used_by_fkey"
            columns: ["used_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string
          email: string
          id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name: string
          email: string
          id: string
        }
        Update: {
          created_at?: string
          display_name?: string
          email?: string
          id?: string
        }
        Relationships: []
      }
      workspace_memberships: {
        Row: {
          created_at: string
          firm_id: string
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          firm_id: string
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          firm_id?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_memberships_firm_id_user_id_fkey"
            columns: ["firm_id", "user_id"]
            isOneToOne: false
            referencedRelation: "firm_memberships"
            referencedColumns: ["firm_id", "user_id"]
          },
          {
            foreignKeyName: "workspace_memberships_firm_id_workspace_id_fkey"
            columns: ["firm_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["firm_id", "id"]
          },
        ]
      }
      workspaces: {
        Row: {
          created_at: string
          created_by: string | null
          firm_id: string
          id: string
          index_version: number
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          firm_id: string
          id?: string
          index_version?: number
          name: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          firm_id?: string
          id?: string
          index_version?: number
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspaces_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspaces_firm_id_fkey"
            columns: ["firm_id"]
            isOneToOne: false
            referencedRelation: "firms"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      abandon_upload: {
        Args: { p_actor: string; p_upload: string }
        Returns: undefined
      }
      assign_workspace_member: {
        Args: { p_actor: string; p_user: string; p_workspace: string }
        Returns: undefined
      }
      begin_finalize: {
        Args: { p_actor: string; p_upload: string; p_workspace: string }
        Returns: {
          document_id: string
          duplicate: boolean
          path: string
          rejection: string
        }[]
      }
      chat_finish: {
        Args: {
          p_actor: string
          p_answer_key: string
          p_cache_answer: Json
          p_cache_evidence: Json
          p_document: string
          p_key: string
          p_question: string
          p_result: Json
          p_snapshot: Json
          p_workspace: string
        }
        Returns: Json
      }
      chat_history: {
        Args: { p_actor: string; p_workspace: string }
        Returns: Json
      }
      chat_read_cache: {
        Args: {
          p_actor: string
          p_answer_key: string
          p_document: string
          p_key: string
          p_workspace: string
        }
        Returns: Json
      }
      chat_retrieve: {
        Args: {
          p_actor: string
          p_direct: string[]
          p_document: string
          p_exact: string[]
          p_expanded: string[]
          p_identifiers: boolean
          p_roles: string[]
          p_snapshot: Json
          p_temporal: boolean
          p_workspace: string
        }
        Returns: Json
      }
      claim_cleanup: {
        Args: { p_limit: number }
        Returns: {
          action: string
          path: string
        }[]
      }
      claim_job: {
        Args: { p_page_version: number }
        Returns: {
          attempt: number
          document_id: string
          job_id: string
          lease: string
          max_pages: number
          media_type: string
          pages_saved: number[]
          path: string
          sha256_hex: string
        }[]
      }
      complete_cleanup: {
        Args: { p_action: string; p_path: string }
        Returns: undefined
      }
      create_firm: {
        Args: { p_actor: string; p_name: string }
        Returns: string
      }
      create_invite: {
        Args: {
          p_actor: string
          p_firm: string
          p_role: Database["public"]["Enums"]["member_role"]
          p_token_hash_hex: string
          p_workspace: string
        }
        Returns: {
          expires_at: string
          id: string
        }[]
      }
      create_workspace: {
        Args: { p_actor: string; p_firm: string; p_name: string }
        Returns: string
      }
      fail_cleanup: {
        Args: { p_error: string; p_path: string }
        Returns: undefined
      }
      fail_job: {
        Args: {
          p_code: string
          p_job: string
          p_kind: string
          p_lease: string
          p_page: number
          p_wait_seconds: number
        }
        Returns: undefined
      }
      finalize_upload: {
        Args: {
          p_actor: string
          p_media_type: string
          p_path: string
          p_sha256_hex: string
          p_size: number
          p_upload: string
          p_workspace: string
        }
        Returns: {
          document_id: string
          duplicate: boolean
        }[]
      }
      finish_model_call: {
        Args: {
          p_call: string
          p_ms: number
          p_outcome: string
          p_retry_seconds: number
          p_status: number
          p_tokens_in: number
          p_tokens_out: number
        }
        Returns: undefined
      }
      get_document_source: {
        Args: { p_actor: string; p_document: string }
        Returns: string
      }
      get_page_source: {
        Args: { p_actor: string; p_document: string; p_page: number }
        Returns: {
          media_type: string
          path: string
          rotation: number
        }[]
      }
      init_upload: {
        Args: {
          p_actor: string
          p_filename: string
          p_media_type: string
          p_size: number
          p_workspace: string
        }
        Returns: {
          expires_at: string
          path: string
          upload_id: string
        }[]
      }
      list_invites: {
        Args: { p_actor: string; p_firm: string }
        Returns: {
          created_at: string
          expires_at: string
          id: string
          role: Database["public"]["Enums"]["member_role"]
          workspace_id: string
        }[]
      }
      load_pages: {
        Args: { p_job: string; p_lease: string }
        Returns: {
          content: Json
          extractor: string
          height: number
          method: string
          page_no: number
          rotation: number
          warnings: Json
          width: number
        }[]
      }
      practice_metrics: {
        Args: { p_actor: string; p_firm: string }
        Returns: Json
      }
      publish_document: {
        Args: {
          p_chunk_count: number
          p_fact_count: number
          p_job: string
          p_lease: string
        }
        Returns: undefined
      }
      redeem_invite: {
        Args: { p_actor: string; p_token_hash_hex: string }
        Returns: {
          firm_id: string
          role: Database["public"]["Enums"]["member_role"]
          workspace_id: string
        }[]
      }
      reject_upload: {
        Args: {
          p_actor: string
          p_reason: string
          p_upload: string
          p_workspace: string
        }
        Returns: undefined
      }
      renew_lease: {
        Args: { p_job: string; p_lease: string }
        Returns: undefined
      }
      reserve_chat_call: {
        Args: { p_actor: string; p_model: string; p_workspace: string }
        Returns: {
          call_id: string
          reason: string
          wait_seconds: number
        }[]
      }
      reserve_model_call: {
        Args: {
          p_job: string
          p_lease: string
          p_model: string
          p_page: number
          p_purpose: string
        }
        Returns: {
          call_id: string
          failures: number
          reason: string
          wait_seconds: number
        }[]
      }
      retry_document: {
        Args: { p_actor: string; p_document: string }
        Returns: undefined
      }
      revoke_invite: {
        Args: { p_actor: string; p_firm: string; p_invite: string }
        Returns: undefined
      }
      save_chunks: {
        Args: { p_chunks: Json; p_job: string; p_lease: string }
        Returns: undefined
      }
      save_extraction: {
        Args: {
          p_data: Json
          p_facts: Json
          p_job: string
          p_lease: string
          p_type: string
        }
        Returns: undefined
      }
      save_page: {
        Args: {
          p_content: Json
          p_extractor: string
          p_height: number
          p_job: string
          p_lease: string
          p_method: string
          p_page: number
          p_rotation: number
          p_warnings: Json
          p_width: number
        }
        Returns: undefined
      }
      set_job_stage: {
        Args: {
          p_job: string
          p_lease: string
          p_page_count: number
          p_stage: Database["public"]["Enums"]["processing_stage"]
        }
        Returns: undefined
      }
      set_member_role: {
        Args: {
          p_actor: string
          p_firm: string
          p_role: Database["public"]["Enums"]["member_role"]
          p_user: string
        }
        Returns: undefined
      }
      stage_upload: {
        Args: {
          p_actor: string
          p_media_type: string
          p_sha256_hex: string
          p_size: number
          p_upload: string
          p_workspace: string
        }
        Returns: {
          document_id: string
          path: string
        }[]
      }
      unassign_workspace_member: {
        Args: { p_actor: string; p_user: string; p_workspace: string }
        Returns: undefined
      }
      yield_job: {
        Args: { p_job: string; p_lease: string }
        Returns: undefined
      }
    }
    Enums: {
      document_status: "queued" | "processing" | "ready" | "failed"
      member_role: "owner" | "admin" | "accountant" | "client"
      processing_stage: "extraction" | "validation" | "indexing"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      document_status: ["queued", "processing", "ready", "failed"],
      member_role: ["owner", "admin", "accountant", "client"],
      processing_stage: ["extraction", "validation", "indexing"],
    },
  },
} as const
