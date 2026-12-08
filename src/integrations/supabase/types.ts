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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      agent_tasks: {
        Row: {
          agent: string
          attempts: number
          business_id: string
          completed_at: string | null
          created_at: string
          dedupe_key: string
          depends_on: string[]
          error: string | null
          id: string
          input: NonNullable<Json>
          locked_at: string | null
          max_attempts: number
          owner_id: string
          priority: number
          result: Json | null
          scheduled_at: string
          sources: NonNullable<Json>
          status: string
          step: string
          title: string
          workflow_id: string | null
        }
        ComputedFields: never
        Insert: {
          agent: string
          attempts?: number
          business_id: string
          completed_at?: string | null
          created_at?: string
          dedupe_key: string
          depends_on?: string[]
          error?: string | null
          id?: string
          input?: NonNullable<Json>
          locked_at?: string | null
          max_attempts?: number
          owner_id: string
          priority?: number
          result?: Json | null
          scheduled_at?: string
          sources?: NonNullable<Json>
          status?: string
          step: string
          title: string
          workflow_id?: string | null
        }
        Update: {
          agent?: string
          attempts?: number
          business_id?: string
          completed_at?: string | null
          created_at?: string
          dedupe_key?: string
          depends_on?: string[]
          error?: string | null
          id?: string
          input?: NonNullable<Json>
          locked_at?: string | null
          max_attempts?: number
          owner_id?: string
          priority?: number
          result?: Json | null
          scheduled_at?: string
          sources?: NonNullable<Json>
          status?: string
          step?: string
          title?: string
          workflow_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_tasks_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_tasks_workflow_id_fkey"
            columns: ["workflow_id"]
            isOneToOne: false
            referencedRelation: "workflows"
            referencedColumns: ["id"]
          },
        ]
      }
      api_usage: {
        Row: {
          cost_eur: number
          cost_usd: number
          created_at: string
          id: string
          input_tokens: number
          kind: string
          model: string | null
          output_tokens: number
          owner_id: string
          provider: string
          queries: number
          research_id: string | null
          status: string
          tokens: number
        }
        ComputedFields: never
        Insert: {
          cost_eur?: number
          cost_usd?: number
          created_at?: string
          id?: string
          input_tokens?: number
          kind: string
          model?: string | null
          output_tokens?: number
          owner_id: string
          provider: string
          queries?: number
          research_id?: string | null
          status?: string
          tokens?: number
        }
        Update: {
          cost_eur?: number
          cost_usd?: number
          created_at?: string
          id?: string
          input_tokens?: number
          kind?: string
          model?: string | null
          output_tokens?: number
          owner_id?: string
          provider?: string
          queries?: number
          research_id?: string | null
          status?: string
          tokens?: number
        }
        Relationships: [
          {
            foreignKeyName: "api_usage_research_id_fkey"
            columns: ["research_id"]
            isOneToOne: false
            referencedRelation: "market_research"
            referencedColumns: ["id"]
          },
        ]
      }
      businesses: {
        Row: {
          created_at: string
          id: string
          name: string
          owner_id: string
          revision: number
          state: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name?: string
          owner_id?: string
          revision?: number
          state?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          owner_id?: string
          revision?: number
          state?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      channel_assessments: {
        Row: {
          channel: string
          economics: NonNullable<Json>
          id: string
          opportunity_id: string
          owner_id: string
          reason: string
          rule_checked_at: string | null
          rule_source: string | null
          status: string
          technical_status: string
        }
        ComputedFields: never
        Insert: {
          channel: string
          economics?: NonNullable<Json>
          id?: string
          opportunity_id: string
          owner_id: string
          reason?: string
          rule_checked_at?: string | null
          rule_source?: string | null
          status: string
          technical_status?: string
        }
        Update: {
          channel?: string
          economics?: NonNullable<Json>
          id?: string
          opportunity_id?: string
          owner_id?: string
          reason?: string
          rule_checked_at?: string | null
          rule_source?: string | null
          status?: string
          technical_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_assessments_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "product_opportunities"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_listings: {
        Row: {
          approval_id: string
          business_id: string
          channel: string
          created_at: string
          error: string | null
          external_id: string | null
          id: string
          idempotency_key: string
          owner_id: string
          price: number | null
          status: string
          title: string
          updated_at: string
          url: string | null
          workflow_id: string | null
        }
        ComputedFields: never
        Insert: {
          approval_id: string
          business_id: string
          channel: string
          created_at?: string
          error?: string | null
          external_id?: string | null
          id?: string
          idempotency_key: string
          owner_id: string
          price?: number | null
          status?: string
          title: string
          updated_at?: string
          url?: string | null
          workflow_id?: string | null
        }
        Update: {
          approval_id?: string
          business_id?: string
          channel?: string
          created_at?: string
          error?: string | null
          external_id?: string | null
          id?: string
          idempotency_key?: string
          owner_id?: string
          price?: number | null
          status?: string
          title?: string
          updated_at?: string
          url?: string | null
          workflow_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "channel_listings_approval_id_fkey"
            columns: ["approval_id"]
            isOneToOne: true
            referencedRelation: "operation_approvals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_listings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_listings_workflow_id_fkey"
            columns: ["workflow_id"]
            isOneToOne: false
            referencedRelation: "workflows"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_orders: {
        Row: {
          channel: string
          currency: string
          external_id: string
          id: string
          items: NonNullable<Json>
          owner_id: string
          placed_at: string | null
          reference: string
          status: string
          synced_at: string
          total: number | null
        }
        ComputedFields: never
        Insert: {
          channel: string
          currency?: string
          external_id: string
          id?: string
          items?: NonNullable<Json>
          owner_id: string
          placed_at?: string | null
          reference?: string
          status?: string
          synced_at?: string
          total?: number | null
        }
        Update: {
          channel?: string
          currency?: string
          external_id?: string
          id?: string
          items?: NonNullable<Json>
          owner_id?: string
          placed_at?: string | null
          reference?: string
          status?: string
          synced_at?: string
          total?: number | null
        }
        Relationships: []
      }
      market_research: {
        Row: {
          agent: string
          business_id: string
          completed_at: string | null
          created_at: string
          error: string | null
          id: string
          owner_id: string
          parent_id: string | null
          queries: string[]
          question: string
          report: Json | null
          status: string
        }
        ComputedFields: never
        Insert: {
          agent?: string
          business_id: string
          completed_at?: string | null
          created_at?: string
          error?: string | null
          id?: string
          owner_id: string
          parent_id?: string | null
          queries?: string[]
          question: string
          report?: Json | null
          status?: string
        }
        Update: {
          agent?: string
          business_id?: string
          completed_at?: string | null
          created_at?: string
          error?: string | null
          id?: string
          owner_id?: string
          parent_id?: string | null
          queries?: string[]
          question?: string
          report?: Json | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "market_research_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      operation_approvals: {
        Row: {
          amount: number | null
          business_id: string
          created_at: string
          decided_at: string | null
          id: string
          kind: string
          owner_id: string
          payload: NonNullable<Json>
          payload_hash: string
          status: string
          task_id: string | null
          title: string
          used_at: string | null
          workflow_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          business_id: string
          created_at?: string
          decided_at?: string | null
          id?: string
          kind: string
          owner_id: string
          payload: NonNullable<Json>
          payload_hash: string
          status?: string
          task_id?: string | null
          title: string
          used_at?: string | null
          workflow_id?: string | null
        }
        Update: {
          amount?: number | null
          business_id?: string
          created_at?: string
          decided_at?: string | null
          id?: string
          kind?: string
          owner_id?: string
          payload?: NonNullable<Json>
          payload_hash?: string
          status?: string
          task_id?: string | null
          title?: string
          used_at?: string | null
          workflow_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "operation_approvals_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operation_approvals_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "agent_tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operation_approvals_workflow_id_fkey"
            columns: ["workflow_id"]
            isOneToOne: false
            referencedRelation: "workflows"
            referencedColumns: ["id"]
          },
        ]
      }
      operation_log: {
        Row: {
          created_at: string
          detail: string
          id: string
          kind: string
          owner_id: string
          ref: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: string
          id?: string
          kind: string
          owner_id: string
          ref?: string | null
        }
        Update: {
          created_at?: string
          detail?: string
          id?: string
          kind?: string
          owner_id?: string
          ref?: string | null
        }
        Relationships: []
      }
      opportunity_offers: {
        Row: {
          facts: NonNullable<Json>
          id: string
          kind: string
          opportunity_id: string
          owner_id: string
          source_url: string
          supplier_id: string | null
          verified_at: string
        }
        ComputedFields: never
        Insert: {
          facts?: NonNullable<Json>
          id?: string
          kind?: string
          opportunity_id: string
          owner_id: string
          source_url: string
          supplier_id?: string | null
          verified_at?: string
        }
        Update: {
          facts?: NonNullable<Json>
          id?: string
          kind?: string
          opportunity_id?: string
          owner_id?: string
          source_url?: string
          supplier_id?: string | null
          verified_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "opportunity_offers_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "product_opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_offers_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      product_opportunities: {
        Row: {
          alternatives: string[]
          blockers: string[]
          business_id: string
          business_model: string
          category: string
          classification: string
          created_at: string
          economics: NonNullable<Json>
          facts: NonNullable<Json>
          id: string
          name: string
          owner_id: string
          potential_score: number
          prices_checked_at: string | null
          reasons: NonNullable<Json>
          reliability_class: string
          reliability_score: number
          research_id: string
          risks: string[]
          status: string
        }
        ComputedFields: never
        Insert: {
          alternatives?: string[]
          blockers?: string[]
          business_id: string
          business_model?: string
          category?: string
          classification?: string
          created_at?: string
          economics?: NonNullable<Json>
          facts?: NonNullable<Json>
          id?: string
          name: string
          owner_id: string
          potential_score?: number
          prices_checked_at?: string | null
          reasons?: NonNullable<Json>
          reliability_class?: string
          reliability_score?: number
          research_id: string
          risks?: string[]
          status?: string
        }
        Update: {
          alternatives?: string[]
          blockers?: string[]
          business_id?: string
          business_model?: string
          category?: string
          classification?: string
          created_at?: string
          economics?: NonNullable<Json>
          facts?: NonNullable<Json>
          id?: string
          name?: string
          owner_id?: string
          potential_score?: number
          prices_checked_at?: string | null
          reasons?: NonNullable<Json>
          reliability_class?: string
          reliability_score?: number
          research_id?: string
          risks?: string[]
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_opportunities_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_opportunities_research_id_fkey"
            columns: ["research_id"]
            isOneToOne: false
            referencedRelation: "market_research"
            referencedColumns: ["id"]
          },
        ]
      }
      research_sources: {
        Row: {
          accessed_at: string
          excerpt: string
          id: string
          owner_id: string
          position: number
          published_at: string | null
          research_id: string
          title: string | null
          url: string
        }
        ComputedFields: never
        Insert: {
          accessed_at?: string
          excerpt?: string
          id?: string
          owner_id: string
          position: number
          published_at?: string | null
          research_id: string
          title?: string | null
          url: string
        }
        Update: {
          accessed_at?: string
          excerpt?: string
          id?: string
          owner_id?: string
          position?: number
          published_at?: string | null
          research_id?: string
          title?: string | null
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "research_sources_research_id_fkey"
            columns: ["research_id"]
            isOneToOne: false
            referencedRelation: "market_research"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          created_at: string
          domain: string
          id: string
          kind: string
          name: string
          notes: string
          owner_id: string
          research_id: string | null
          url: string
          verification: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          domain: string
          id?: string
          kind?: string
          name: string
          notes?: string
          owner_id: string
          research_id?: string | null
          url: string
          verification?: string
        }
        Update: {
          created_at?: string
          domain?: string
          id?: string
          kind?: string
          name?: string
          notes?: string
          owner_id?: string
          research_id?: string | null
          url?: string
          verification?: string
        }
        Relationships: [
          {
            foreignKeyName: "suppliers_research_id_fkey"
            columns: ["research_id"]
            isOneToOne: false
            referencedRelation: "market_research"
            referencedColumns: ["id"]
          },
        ]
      }
      workflows: {
        Row: {
          business_id: string
          created_at: string
          id: string
          opportunity_id: string | null
          owner_id: string
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          opportunity_id?: string | null
          owner_id: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          opportunity_id?: string | null
          owner_id?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflows_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflows_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "product_opportunities"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      approve_operation: {
        Args: { p_id: string; p_owner: string }
        Returns: Json
      }
      claim_agent_task: { Args: { p_owner: string }; Returns: Json }
      consume_operation_approval: {
        Args: { p_hash: string; p_id: string; p_kind: string; p_owner: string }
        Returns: boolean
      }
      reserve_ai_call: {
        Args: {
          p_daily: number
          p_global_monthly: number
          p_kind: string
          p_model: string
          p_monthly: number
          p_owner: string
        }
        Returns: Json
      }
      start_agent_research: {
        Args: {
          p_agent: string
          p_business: string
          p_daily_limit: number
          p_monthly_cap_eur: number
          p_owner: string
          p_parent: string
          p_queries: string[]
          p_question: string
          p_reserve_eur: number
        }
        Returns: Json
      }
      start_market_research: {
        Args: {
          p_business: string
          p_daily_limit: number
          p_monthly_cap_eur: number
          p_owner: string
          p_queries: string[]
          p_question: string
          p_reserve_eur: number
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
