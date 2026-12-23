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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      activities: {
        Row: {
          author_id: string
          created_at: string
          description: string | null
          id: string
          lead_id: string
          occurred_at: string
          title: string
          type: Database["public"]["Enums"]["activity_type"]
          workspace_id: string
        }
        Insert: {
          author_id: string
          created_at?: string
          description?: string | null
          id?: string
          lead_id: string
          occurred_at?: string
          title: string
          type: Database["public"]["Enums"]["activity_type"]
          workspace_id: string
        }
        Update: {
          author_id?: string
          created_at?: string
          description?: string | null
          id?: string
          lead_id?: string
          occurred_at?: string
          title?: string
          type?: Database["public"]["Enums"]["activity_type"]
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "activities_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      api_tokens: {
        Row: {
          created_at: string
          created_by: string
          expires_at: string | null
          id: string
          last_used_at: string | null
          name: string
          revoked_at: string | null
          scopes: string[]
          token_hash: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by: string
          expires_at?: string | null
          id?: string
          last_used_at?: string | null
          name: string
          revoked_at?: string | null
          scopes?: string[]
          token_hash: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          expires_at?: string | null
          id?: string
          last_used_at?: string | null
          name?: string
          revoked_at?: string | null
          scopes?: string[]
          token_hash?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "api_tokens_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "api_tokens_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_connections: {
        Row: {
          access_token: string | null
          account_avatar: string | null
          account_handle: string | null
          account_name: string | null
          connected_at: string
          connected_by: string | null
          error_message: string | null
          external_config: Json
          id: string
          provider: Database["public"]["Enums"]["channel_provider"]
          status: Database["public"]["Enums"]["channel_status"]
          token_expires_at: string | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          access_token?: string | null
          account_avatar?: string | null
          account_handle?: string | null
          account_name?: string | null
          connected_at?: string
          connected_by?: string | null
          error_message?: string | null
          external_config?: Json
          id?: string
          provider: Database["public"]["Enums"]["channel_provider"]
          status?: Database["public"]["Enums"]["channel_status"]
          token_expires_at?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          access_token?: string | null
          account_avatar?: string | null
          account_handle?: string | null
          account_name?: string | null
          connected_at?: string
          connected_by?: string | null
          error_message?: string | null
          external_config?: Json
          id?: string
          provider?: Database["public"]["Enums"]["channel_provider"]
          status?: Database["public"]["Enums"]["channel_status"]
          token_expires_at?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_connections_connected_by_fkey"
            columns: ["connected_by"]
            isOneToOne: false
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_connections_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      companies: {
        Row: {
          category: string | null
          city: string | null
          cnpj: string | null
          created_at: string
          current_crm: string | null
          employee_count: string | null
          faturamento_estimado: string | null
          id: string
          linkedin_url: string | null
          name: string
          notes: string | null
          segment: string | null
          state: string | null
          updated_at: string
          website: string | null
          workspace_id: string
        }
        Insert: {
          category?: string | null
          city?: string | null
          cnpj?: string | null
          created_at?: string
          current_crm?: string | null
          employee_count?: string | null
          faturamento_estimado?: string | null
          id?: string
          linkedin_url?: string | null
          name: string
          notes?: string | null
          segment?: string | null
          state?: string | null
          updated_at?: string
          website?: string | null
          workspace_id: string
        }
        Update: {
          category?: string | null
          city?: string | null
          cnpj?: string | null
          created_at?: string
          current_crm?: string | null
          employee_count?: string | null
          faturamento_estimado?: string | null
          id?: string
          linkedin_url?: string | null
          name?: string
          notes?: string | null
          segment?: string | null
          state?: string | null
          updated_at?: string
          website?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "companies_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          assigned_to: string | null
          channel_connection_id: string
          contact_avatar_url: string | null
          contact_handle: string | null
          contact_name: string | null
          created_at: string
          deal_id: string | null
          id: string
          last_message_at: string
          last_message_preview: string | null
          lead_id: string | null
          provider: Database["public"]["Enums"]["channel_provider"]
          provider_contact_ref: string | null
          routed_at: string | null
          provider_thread_id: string
          status: Database["public"]["Enums"]["conversation_status"]
          unread_count: number
          updated_at: string
          workspace_id: string
        }
        Insert: {
          assigned_to?: string | null
          channel_connection_id: string
          contact_avatar_url?: string | null
          contact_handle?: string | null
          contact_name?: string | null
          created_at?: string
          deal_id?: string | null
          id?: string
          last_message_at?: string
          last_message_preview?: string | null
          lead_id?: string | null
          provider: Database["public"]["Enums"]["channel_provider"]
          provider_contact_ref?: string | null
          routed_at?: string | null
          provider_thread_id: string
          status?: Database["public"]["Enums"]["conversation_status"]
          unread_count?: number
          updated_at?: string
          workspace_id: string
        }
        Update: {
          assigned_to?: string | null
          channel_connection_id?: string
          contact_avatar_url?: string | null
          contact_handle?: string | null
          contact_name?: string | null
          created_at?: string
          deal_id?: string | null
          id?: string
          last_message_at?: string
          last_message_preview?: string | null
          lead_id?: string | null
          provider?: Database["public"]["Enums"]["channel_provider"]
          provider_contact_ref?: string | null
          routed_at?: string | null
          provider_thread_id?: string
          status?: Database["public"]["Enums"]["conversation_status"]
          unread_count?: number
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_channel_connection_id_fkey"
            columns: ["channel_connection_id"]
            isOneToOne: false
            referencedRelation: "channel_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      custom_field_definitions: {
        Row: {
          created_at: string
          entity_type: Database["public"]["Enums"]["custom_field_entity"]
          field_type: Database["public"]["Enums"]["custom_field_type"]
          group_name: string
          id: string
          is_active: boolean
          is_required: boolean
          label: string
          options: Json | null
          placeholder: string | null
          sort_order: number
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          entity_type: Database["public"]["Enums"]["custom_field_entity"]
          field_type?: Database["public"]["Enums"]["custom_field_type"]
          group_name?: string
          id?: string
          is_active?: boolean
          is_required?: boolean
          label: string
          options?: Json | null
          placeholder?: string | null
          sort_order?: number
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          entity_type?: Database["public"]["Enums"]["custom_field_entity"]
          field_type?: Database["public"]["Enums"]["custom_field_type"]
          group_name?: string
          id?: string
          is_active?: boolean
          is_required?: boolean
          label?: string
          options?: Json | null
          placeholder?: string | null
          sort_order?: number
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "custom_field_definitions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      custom_field_values: {
        Row: {
          created_at: string
          entity_id: string
          field_id: string
          id: string
          updated_at: string
          value: string | null
          workspace_id: string
        }
        Insert: {
          created_at?: string
          entity_id: string
          field_id: string
          id?: string
          updated_at?: string
          value?: string | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          entity_id?: string
          field_id?: string
          id?: string
          updated_at?: string
          value?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "custom_field_values_field_id_fkey"
            columns: ["field_id"]
            isOneToOne: false
            referencedRelation: "custom_field_definitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_field_values_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      dashboard_goals: {
        Row: {
          annual_revenue: number
          created_at: string
          id: string
          leads: number
          month: number
          pipeline_id: string | null
          revenue: number
          sales: number
          updated_at: string
          workspace_id: string
          year: number
        }
        Insert: {
          annual_revenue?: number
          created_at?: string
          id?: string
          leads?: number
          month: number
          pipeline_id?: string | null
          revenue?: number
          sales?: number
          updated_at?: string
          workspace_id: string
          year: number
        }
        Update: {
          annual_revenue?: number
          created_at?: string
          id?: string
          leads?: number
          month?: number
          pipeline_id?: string | null
          revenue?: number
          sales?: number
          updated_at?: string
          workspace_id?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "dashboard_goals_pipeline_id_fkey"
            columns: ["pipeline_id"]
            isOneToOne: false
            referencedRelation: "pipelines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dashboard_goals_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      dashboard_widgets: {
        Row: {
          aggregation: string
          created_at: string
          dashboard_id: string
          description: string | null
          dimension: string | null
          filters: Json
          goal: number | null
          id: string
          layout: Json
          metric: string
          sort_order: number
          time_basis: string
          title: string
          updated_at: string
          visual_options: Json
          visualization: string
          workspace_id: string
        }
        Insert: {
          aggregation?: string
          created_at?: string
          dashboard_id: string
          description?: string | null
          dimension?: string | null
          filters?: Json
          goal?: number | null
          id?: string
          layout?: Json
          metric: string
          sort_order?: number
          time_basis?: string
          title: string
          updated_at?: string
          visual_options?: Json
          visualization?: string
          workspace_id: string
        }
        Update: {
          aggregation?: string
          created_at?: string
          dashboard_id?: string
          description?: string | null
          dimension?: string | null
          filters?: Json
          goal?: number | null
          id?: string
          layout?: Json
          metric?: string
          sort_order?: number
          time_basis?: string
          title?: string
          updated_at?: string
          visual_options?: Json
          visualization?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dashboard_widgets_dashboard_id_fkey"
            columns: ["dashboard_id"]
            isOneToOne: false
            referencedRelation: "dashboards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dashboard_widgets_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      dashboards: {
        Row: {
          created_at: string
          created_by: string | null
          default_filters: Json
          description: string | null
          id: string
          is_default: boolean
          name: string
          pipeline_ids: string[]
          sort_order: number
          template_key: string | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          default_filters?: Json
          description?: string | null
          id?: string
          is_default?: boolean
          name: string
          pipeline_ids?: string[]
          sort_order?: number
          template_key?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          default_filters?: Json
          description?: string | null
          id?: string
          is_default?: boolean
          name?: string
          pipeline_ids?: string[]
          sort_order?: number
          template_key?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dashboards_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dashboards_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      deal_activities: {
        Row: {
          action_label: string | null
          activity_type: Database["public"]["Enums"]["playbook_activity_type"]
          assigned_to: string | null
          completed_at: string | null
          completed_by: string | null
          created_at: string
          day_offset: number
          deal_id: string
          due_date: string | null
          icon_key: string | null
          id: string
          is_custom: boolean
          notes: string | null
          order_index: number
          priority: string
          reminder_at: string | null
          reminder_sent_at: string | null
          scheduled_end_at: string | null
          scheduled_start_at: string | null
          script: string | null
          source_template_id: string | null
          title: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          action_label?: string | null
          activity_type?: Database["public"]["Enums"]["playbook_activity_type"]
          assigned_to?: string | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          day_offset?: number
          deal_id: string
          due_date?: string | null
          icon_key?: string | null
          id?: string
          is_custom?: boolean
          notes?: string | null
          order_index?: number
          priority?: string
          reminder_at?: string | null
          reminder_sent_at?: string | null
          scheduled_end_at?: string | null
          scheduled_start_at?: string | null
          script?: string | null
          source_template_id?: string | null
          title: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          action_label?: string | null
          activity_type?: Database["public"]["Enums"]["playbook_activity_type"]
          assigned_to?: string | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          day_offset?: number
          deal_id?: string
          due_date?: string | null
          icon_key?: string | null
          id?: string
          is_custom?: boolean
          notes?: string | null
          order_index?: number
          priority?: string
          reminder_at?: string | null
          reminder_sent_at?: string | null
          scheduled_end_at?: string | null
          scheduled_start_at?: string | null
          script?: string | null
          source_template_id?: string | null
          title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deal_activities_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_activities_completed_by_fkey"
            columns: ["completed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_activities_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_activities_source_template_id_fkey"
            columns: ["source_template_id"]
            isOneToOne: false
            referencedRelation: "pipeline_stage_activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_activities_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      deal_history: {
        Row: {
          created_at: string
          deal_id: string
          details: string | null
          edited_at: string | null
          event_type: Database["public"]["Enums"]["deal_history_event"]
          id: string
          new_value: string | null
          old_value: string | null
          user_id: string | null
          workspace_id: string
        }
        Insert: {
          created_at?: string
          deal_id: string
          details?: string | null
          edited_at?: string | null
          event_type: Database["public"]["Enums"]["deal_history_event"]
          id?: string
          new_value?: string | null
          old_value?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          deal_id?: string
          details?: string | null
          edited_at?: string | null
          event_type?: Database["public"]["Enums"]["deal_history_event"]
          id?: string
          new_value?: string | null
          old_value?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deal_history_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_history_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_history_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      deal_tags: {
        Row: {
          created_at: string
          deal_id: string
          tag_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          deal_id: string
          tag_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          deal_id?: string
          tag_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deal_tags_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_tags_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tags"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_tags_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      deals: {
        Row: {
          acquisition_channel: string | null
          closed_at: string | null
          company_id: string | null
          contract_url: string | null
          created_at: string
          due_date: string | null
          expected_close_date: string | null
          id: string
          landing_page_url: string | null
          lead_id: string | null
          lost_reason: string | null
          origin_page: string | null
          owner_id: string
          payment_url: string | null
          pipeline_id: string
          product_name: string | null
          proposal_url: string | null
          scheduling_url: string | null
          stage_entered_at: string
          stage_id: string
          status: string
          temperature: string | null
          title: string
          updated_at: string
          utm_campaign: string | null
          utm_content: string | null
          utm_medium: string | null
          utm_source: string | null
          utm_term: string | null
          value: number | null
          workspace_id: string
        }
        Insert: {
          acquisition_channel?: string | null
          closed_at?: string | null
          company_id?: string | null
          contract_url?: string | null
          created_at?: string
          due_date?: string | null
          expected_close_date?: string | null
          id?: string
          landing_page_url?: string | null
          lead_id?: string | null
          lost_reason?: string | null
          origin_page?: string | null
          owner_id: string
          payment_url?: string | null
          pipeline_id: string
          product_name?: string | null
          proposal_url?: string | null
          scheduling_url?: string | null
          stage_entered_at?: string
          stage_id: string
          status?: string
          temperature?: string | null
          title: string
          updated_at?: string
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
          value?: number | null
          workspace_id: string
        }
        Update: {
          acquisition_channel?: string | null
          closed_at?: string | null
          company_id?: string | null
          contract_url?: string | null
          created_at?: string
          due_date?: string | null
          expected_close_date?: string | null
          id?: string
          landing_page_url?: string | null
          lead_id?: string | null
          lost_reason?: string | null
          origin_page?: string | null
          owner_id?: string
          payment_url?: string | null
          pipeline_id?: string
          product_name?: string | null
          proposal_url?: string | null
          scheduling_url?: string | null
          stage_entered_at?: string
          stage_id?: string
          status?: string
          temperature?: string | null
          title?: string
          updated_at?: string
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
          value?: number | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deals_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_pipeline_id_fkey"
            columns: ["pipeline_id"]
            isOneToOne: false
            referencedRelation: "pipelines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "pipeline_stages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      inbound_webhook_submissions: {
        Row: {
          answers: Json
          body_hash: string | null
          contact_id: string | null
          content_type: string | null
          deal_id: string | null
          error_message: string | null
          id: string
          raw: Json | null
          received_at: string
          status: string
          utm: Json
          webhook_id: string
          workspace_id: string
        }
        Insert: {
          answers?: Json
          body_hash?: string | null
          contact_id?: string | null
          content_type?: string | null
          deal_id?: string | null
          error_message?: string | null
          id?: string
          raw?: Json | null
          received_at?: string
          status: string
          utm?: Json
          webhook_id: string
          workspace_id: string
        }
        Update: {
          answers?: Json
          body_hash?: string | null
          contact_id?: string | null
          content_type?: string | null
          deal_id?: string | null
          error_message?: string | null
          id?: string
          raw?: Json | null
          received_at?: string
          status?: string
          utm?: Json
          webhook_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inbound_webhook_submissions_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_webhook_submissions_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_webhook_submissions_webhook_id_fkey"
            columns: ["webhook_id"]
            isOneToOne: false
            referencedRelation: "inbound_webhooks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_webhook_submissions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      inbound_webhooks: {
        Row: {
          created_at: string
          default_owner_id: string | null
          default_product: string | null
          default_stage_id: string | null
          default_tags: string[]
          field_map: Json
          id: string
          is_active: boolean
          name: string
          pipeline_id: string | null
          webhook_key: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          default_owner_id?: string | null
          default_product?: string | null
          default_stage_id?: string | null
          default_tags?: string[]
          field_map?: Json
          id?: string
          is_active?: boolean
          name: string
          pipeline_id?: string | null
          webhook_key: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          default_owner_id?: string | null
          default_product?: string | null
          default_stage_id?: string | null
          default_tags?: string[]
          field_map?: Json
          id?: string
          is_active?: boolean
          name?: string
          pipeline_id?: string | null
          webhook_key?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inbound_webhooks_default_owner_id_fkey"
            columns: ["default_owner_id"]
            isOneToOne: false
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_webhooks_default_stage_id_fkey"
            columns: ["default_stage_id"]
            isOneToOne: false
            referencedRelation: "pipeline_stages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_webhooks_pipeline_id_fkey"
            columns: ["pipeline_id"]
            isOneToOne: false
            referencedRelation: "pipelines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_webhooks_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_conversions: {
        Row: {
          answers: NonNullable<Json>
          converted_at: string
          created_at: string
          deal_id: string | null
          extra_tracking: NonNullable<Json>
          fbclid: string | null
          gbraid: string | null
          gclid: string | null
          id: string
          is_new_lead: boolean
          is_paid: boolean | null
          lead_id: string
          page_url: string | null
          referrer: string | null
          source_name: string | null
          submission_id: string | null
          utm_campaign: string | null
          utm_content: string | null
          utm_medium: string | null
          utm_placement: string | null
          utm_source: string | null
          utm_term: string | null
          utm_track: string | null
          wbraid: string | null
          webhook_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          answers?: NonNullable<Json>
          converted_at?: string
          created_at?: string
          deal_id?: string | null
          extra_tracking?: NonNullable<Json>
          fbclid?: string | null
          gbraid?: string | null
          gclid?: string | null
          id?: string
          is_new_lead?: boolean
          is_paid?: never
          lead_id: string
          page_url?: string | null
          referrer?: string | null
          source_name?: string | null
          submission_id?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_placement?: string | null
          utm_source?: string | null
          utm_term?: string | null
          utm_track?: string | null
          wbraid?: string | null
          webhook_id?: string | null
          workspace_id: string
        }
        Update: {
          answers?: NonNullable<Json>
          converted_at?: string
          created_at?: string
          deal_id?: string | null
          extra_tracking?: NonNullable<Json>
          fbclid?: string | null
          gbraid?: string | null
          gclid?: string | null
          id?: string
          is_new_lead?: boolean
          is_paid?: never
          lead_id?: string
          page_url?: string | null
          referrer?: string | null
          source_name?: string | null
          submission_id?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_placement?: string | null
          utm_source?: string | null
          utm_term?: string | null
          utm_track?: string | null
          wbraid?: string | null
          webhook_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_conversions_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_conversions_lead_fkey"
            columns: ["lead_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "lead_conversions_submission_id_fkey"
            columns: ["submission_id"]
            isOneToOne: true
            referencedRelation: "inbound_webhook_submissions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_conversions_webhook_id_fkey"
            columns: ["webhook_id"]
            isOneToOne: false
            referencedRelation: "inbound_webhooks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_conversions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      leads: {
        Row: {
          birthdate: string | null
          company: string | null
          company_id: string | null
          created_at: string
          email: string | null
          estimated_value: number | null
          google_business: string | null
          id: string
          instagram: string | null
          job_title: string | null
          name: string
          notes: string | null
          origin: string | null
          owner_id: string
          phone: string | null
          position: string | null
          status: Database["public"]["Enums"]["lead_status"]
          updated_at: string
          utm_campaign: string | null
          utm_content: string | null
          utm_medium: string | null
          utm_source: string | null
          utm_term: string | null
          utm_track: string | null
          utm_placement: string | null
          page_url: string | null
          website: string | null
          whatsapp: string | null
          workspace_id: string
        }
        Insert: {
          birthdate?: string | null
          company?: string | null
          company_id?: string | null
          created_at?: string
          email?: string | null
          estimated_value?: number | null
          google_business?: string | null
          id?: string
          instagram?: string | null
          job_title?: string | null
          name: string
          notes?: string | null
          origin?: string | null
          owner_id: string
          phone?: string | null
          position?: string | null
          status?: Database["public"]["Enums"]["lead_status"]
          updated_at?: string
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
          utm_track?: string | null
          utm_placement?: string | null
          page_url?: string | null
          website?: string | null
          whatsapp?: string | null
          workspace_id: string
        }
        Update: {
          birthdate?: string | null
          company?: string | null
          company_id?: string | null
          created_at?: string
          email?: string | null
          estimated_value?: number | null
          google_business?: string | null
          id?: string
          instagram?: string | null
          job_title?: string | null
          name?: string
          notes?: string | null
          origin?: string | null
          owner_id?: string
          phone?: string | null
          position?: string | null
          status?: Database["public"]["Enums"]["lead_status"]
          updated_at?: string
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
          utm_track?: string | null
          utm_placement?: string | null
          page_url?: string | null
          website?: string | null
          whatsapp?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "leads_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          content: string | null
          content_type: Database["public"]["Enums"]["message_content_type"]
          conversation_id: string
          created_at: string
          deleted_at: string | null
          direction: Database["public"]["Enums"]["message_direction"]
          edited_at: string | null
          id: string
          media_url: string | null
          provider_message_id: string | null
          provider_timestamp: string
          sender_id: string | null
          sender_type: Database["public"]["Enums"]["message_sender_type"]
          status: Database["public"]["Enums"]["message_status"]
          status_error_code: string | null
          status_error_message: string | null
          workspace_id: string
        }
        Insert: {
          content?: string | null
          content_type?: Database["public"]["Enums"]["message_content_type"]
          conversation_id: string
          created_at?: string
          deleted_at?: string | null
          direction: Database["public"]["Enums"]["message_direction"]
          edited_at?: string | null
          id?: string
          media_url?: string | null
          provider_message_id?: string | null
          provider_timestamp?: string
          sender_id?: string | null
          sender_type: Database["public"]["Enums"]["message_sender_type"]
          status?: Database["public"]["Enums"]["message_status"]
          status_error_code?: string | null
          status_error_message?: string | null
          workspace_id: string
        }
        Update: {
          content?: string | null
          content_type?: Database["public"]["Enums"]["message_content_type"]
          conversation_id?: string
          created_at?: string
          deleted_at?: string | null
          direction?: Database["public"]["Enums"]["message_direction"]
          edited_at?: string | null
          id?: string
          media_url?: string | null
          provider_message_id?: string | null
          provider_timestamp?: string
          sender_id?: string | null
          sender_type?: Database["public"]["Enums"]["message_sender_type"]
          status?: Database["public"]["Enums"]["message_status"]
          status_error_code?: string | null
          status_error_message?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          created_at: string
          email_enabled: boolean
          event_type: string
          id: string
          updated_at: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          email_enabled?: boolean
          event_type: string
          id?: string
          updated_at?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          email_enabled?: boolean
          event_type?: string
          id?: string
          updated_at?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_preferences_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          event_type: string
          id: string
          read_at: string | null
          related_activity_id: string | null
          related_deal_id: string | null
          related_lead_id: string | null
          title: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          body?: string | null
          created_at?: string
          event_type: string
          id?: string
          read_at?: string | null
          related_activity_id?: string | null
          related_deal_id?: string | null
          related_lead_id?: string | null
          title: string
          user_id: string
          workspace_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          event_type?: string
          id?: string
          read_at?: string | null
          related_activity_id?: string | null
          related_deal_id?: string | null
          related_lead_id?: string | null
          title?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_related_activity_id_fkey"
            columns: ["related_activity_id"]
            isOneToOne: false
            referencedRelation: "deal_activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_related_deal_id_fkey"
            columns: ["related_deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_related_lead_id_fkey"
            columns: ["related_lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      pipeline_members: {
        Row: {
          created_at: string
          pipeline_id: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          pipeline_id: string
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          pipeline_id?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pipeline_members_pipeline_id_fkey"
            columns: ["pipeline_id"]
            isOneToOne: false
            referencedRelation: "pipelines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pipeline_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pipeline_members_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      pipeline_stage_activities: {
        Row: {
          action_label: string | null
          activity_type: Database["public"]["Enums"]["playbook_activity_type"]
          created_at: string
          day_offset: number
          icon_key: string | null
          id: string
          is_active: boolean
          order_index: number
          script: string | null
          stage_id: string
          title: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          action_label?: string | null
          activity_type?: Database["public"]["Enums"]["playbook_activity_type"]
          created_at?: string
          day_offset?: number
          icon_key?: string | null
          id?: string
          is_active?: boolean
          order_index?: number
          script?: string | null
          stage_id: string
          title: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          action_label?: string | null
          activity_type?: Database["public"]["Enums"]["playbook_activity_type"]
          created_at?: string
          day_offset?: number
          icon_key?: string | null
          id?: string
          is_active?: boolean
          order_index?: number
          script?: string | null
          stage_id?: string
          title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pipeline_stage_activities_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "pipeline_stages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pipeline_stage_activities_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      pipeline_stages: {
        Row: {
          color: string
          created_at: string
          id: string
          name: string
          order_index: number
          pipeline_id: string
          status_kind: string
          updated_at: string
        }
        Insert: {
          color?: string
          created_at?: string
          id?: string
          name: string
          order_index?: number
          pipeline_id: string
          status_kind?: string
          updated_at?: string
        }
        Update: {
          color?: string
          created_at?: string
          id?: string
          name?: string
          order_index?: number
          pipeline_id?: string
          status_kind?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pipeline_stages_pipeline_id_fkey"
            columns: ["pipeline_id"]
            isOneToOne: false
            referencedRelation: "pipelines"
            referencedColumns: ["id"]
          },
        ]
      }
      pipelines: {
        Row: {
          created_at: string
          id: string
          name: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pipelines_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_access_sessions: {
        Row: {
          admin_email: string
          admin_id: string | null
          ended_at: string | null
          ended_reason: string | null
          entered_at: string
          expires_at: string
          id: string
          workspace_id: string | null
          workspace_name: string
        }
        Insert: {
          admin_email: string
          admin_id?: string | null
          ended_at?: string | null
          ended_reason?: string | null
          entered_at?: string
          expires_at: string
          id?: string
          workspace_id?: string | null
          workspace_name: string
        }
        Update: {
          admin_email?: string
          admin_id?: string | null
          ended_at?: string | null
          ended_reason?: string | null
          entered_at?: string
          expires_at?: string
          id?: string
          workspace_id?: string | null
          workspace_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "platform_access_sessions_admin_id_fkey"
            columns: ["admin_id"]
            isOneToOne: false
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_access_sessions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_admins: {
        Row: {
          created_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "platform_admins_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_plan_events: {
        Row: {
          admin_email: string | null
          admin_id: string | null
          created_at: string
          expires_after: string | null
          expires_before: string | null
          id: number
          kind: string
          note: string | null
          plan_after: string
          plan_before: string
          reason: string | null
          workspace_id: string | null
          workspace_name: string
        }
        Insert: {
          admin_email?: string | null
          admin_id?: string | null
          created_at?: string
          expires_after?: string | null
          expires_before?: string | null
          id?: number
          kind: string
          note?: string | null
          plan_after: string
          plan_before: string
          reason?: string | null
          workspace_id?: string | null
          workspace_name: string
        }
        Update: {
          admin_email?: string | null
          admin_id?: string | null
          created_at?: string
          expires_after?: string | null
          expires_before?: string | null
          id?: number
          kind?: string
          note?: string | null
          plan_after?: string
          plan_before?: string
          reason?: string | null
          workspace_id?: string | null
          workspace_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "platform_plan_events_admin_id_fkey"
            columns: ["admin_id"]
            isOneToOne: false
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_plan_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_plan_grants: {
        Row: {
          expires_on: string | null
          granted_at: string
          granted_by: string | null
          note: string | null
          reason: string
          workspace_id: string
        }
        Insert: {
          expires_on?: string | null
          granted_at?: string
          granted_by?: string | null
          note?: string | null
          reason: string
          workspace_id: string
        }
        Update: {
          expires_on?: string | null
          granted_at?: string
          granted_by?: string | null
          note?: string | null
          reason?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "platform_plan_grants_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_plan_grants_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      playbook_activities: {
        Row: {
          action_label: string | null
          activity_type: Database["public"]["Enums"]["playbook_activity_type"]
          created_at: string
          day_offset: number
          icon_key: string | null
          id: string
          order_index: number
          playbook_id: string
          script: string | null
          title: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          action_label?: string | null
          activity_type: Database["public"]["Enums"]["playbook_activity_type"]
          created_at?: string
          day_offset?: number
          icon_key?: string | null
          id?: string
          order_index?: number
          playbook_id: string
          script?: string | null
          title: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          action_label?: string | null
          activity_type?: Database["public"]["Enums"]["playbook_activity_type"]
          created_at?: string
          day_offset?: number
          icon_key?: string | null
          id?: string
          order_index?: number
          playbook_id?: string
          script?: string | null
          title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "playbook_activities_playbook_id_fkey"
            columns: ["playbook_id"]
            isOneToOne: false
            referencedRelation: "playbooks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "playbook_activities_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      playbooks: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "playbooks_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          full_name: string | null
          id: string
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          full_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          full_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_id_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
        ]
      }
      tags: {
        Row: {
          color: string
          created_at: string
          id: string
          name: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          color?: string
          created_at?: string
          id?: string
          name: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          color?: string
          created_at?: string
          id?: string
          name?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tags_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_delivery_logs: {
        Row: {
          attempt_count: number
          delivered_at: string
          error_message: string | null
          event_type: string
          id: string
          payload: Json
          response_status: number | null
          webhook_id: string
        }
        Insert: {
          attempt_count?: number
          delivered_at?: string
          error_message?: string | null
          event_type: string
          id?: string
          payload?: Json
          response_status?: number | null
          webhook_id: string
        }
        Update: {
          attempt_count?: number
          delivered_at?: string
          error_message?: string | null
          event_type?: string
          id?: string
          payload?: Json
          response_status?: number | null
          webhook_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "webhook_delivery_logs_webhook_id_fkey"
            columns: ["webhook_id"]
            isOneToOne: false
            referencedRelation: "webhook_subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_subscriptions: {
        Row: {
          created_at: string
          events: string[]
          id: string
          is_active: boolean
          last_status_code: number | null
          last_triggered_at: string | null
          name: string
          secret: string
          url: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          events?: string[]
          id?: string
          is_active?: boolean
          last_status_code?: number | null
          last_triggered_at?: string | null
          name: string
          secret: string
          url: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          events?: string[]
          id?: string
          is_active?: boolean
          last_status_code?: number | null
          last_triggered_at?: string | null
          name?: string
          secret?: string
          url?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "webhook_subscriptions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_inbox_settings: {
        Row: {
          auto_lead_enabled: boolean
          created_at: string
          owner_id: string | null
          pipeline_id: string | null
          stage_id: string | null
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        Insert: {
          auto_lead_enabled?: boolean
          created_at?: string
          owner_id?: string | null
          pipeline_id?: string | null
          stage_id?: string | null
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          auto_lead_enabled?: boolean
          created_at?: string
          owner_id?: string | null
          pipeline_id?: string | null
          stage_id?: string | null
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_inbox_settings_pipeline_id_fkey"
            columns: ["pipeline_id"]
            isOneToOne: false
            referencedRelation: "pipelines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_inbox_settings_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "pipeline_stages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_inbox_settings_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_invites: {
        Row: {
          accepted_at: string | null
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string
          role: Database["public"]["Enums"]["member_role"]
          token: string
          workspace_id: string
        }
        Insert: {
          accepted_at?: string | null
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invited_by: string
          role?: Database["public"]["Enums"]["member_role"]
          token?: string
          workspace_id: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string
          role?: Database["public"]["Enums"]["member_role"]
          token?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_invites_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_invites_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_members: {
        Row: {
          joined_at: string
          role: Database["public"]["Enums"]["member_role"]
          user_id: string
          workspace_id: string
        }
        Insert: {
          joined_at?: string
          role?: Database["public"]["Enums"]["member_role"]
          user_id: string
          workspace_id: string
        }
        Update: {
          joined_at?: string
          role?: Database["public"]["Enums"]["member_role"]
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_members_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          billing_plan: Database["public"]["Enums"]["workspace_plan"]
          created_at: string
          currency: string
          id: string
          name: string
          owner_id: string
          plan: Database["public"]["Enums"]["workspace_plan"]
          slug: string
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          timezone: string
          updated_at: string
        }
        Insert: {
          billing_plan?: Database["public"]["Enums"]["workspace_plan"]
          created_at?: string
          currency?: string
          id?: string
          name: string
          owner_id: string
          plan?: Database["public"]["Enums"]["workspace_plan"]
          slug: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          timezone?: string
          updated_at?: string
        }
        Update: {
          billing_plan?: Database["public"]["Enums"]["workspace_plan"]
          created_at?: string
          currency?: string
          id?: string
          name?: string
          owner_id?: string
          plan?: Database["public"]["Enums"]["workspace_plan"]
          slug?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          timezone?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspaces_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "auth_user_emails"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      auth_user_emails: {
        Row: {
          email: string | null
          id: string | null
        }
        Insert: {
          email?: string | null
          id?: string | null
        }
        Update: {
          email?: string | null
          id?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      apply_billing_state: {
        Args: {
          p_billing_plan: string
          p_customer_id: string | null
          p_subscription_id: string | null
          p_workspace_id: string
        }
        Returns: string
      }
      can_access_deal: {
        Args: {
          p_owner_id: string
          p_pipeline_id: string
          p_workspace_id: string
        }
        Returns: boolean
      }
      can_access_lead: {
        Args: { p_owner_id: string; p_workspace_id: string }
        Returns: boolean
      }
      can_access_pipeline: {
        Args: { p_pipeline_id: string; p_workspace_id: string }
        Returns: boolean
      }
      inbox_target_pipeline: {
        Args: { p_pipeline_id: string | null; p_workspace_id: string }
        Returns: string | null
      }
      is_workspace_admin: { Args: { p_workspace_id: string }; Returns: boolean }
      my_pipeline_ids: { Args: never; Returns: string[] }
      my_workspace_ids: { Args: never; Returns: string[] }
      patch_channel_config: {
        Args: { p_connection_id: string; p_patch: Json }
        Returns: undefined
      }
      platform_access_history: {
        Args: { p_limit?: number }
        Returns: {
          admin_email: string
          ended_at: string | null
          ended_reason: string | null
          entered_at: string
          expires_at: string
          id: string
          workspace_id: string | null
          workspace_name: string
        }[]
      }
      platform_account_detail: { Args: { p_workspace_id: string }; Returns: Json }
      platform_accounts: {
        Args: never
        Returns: {
          created_at: string
          id: string
          is_test: boolean
          last_activity_at: string | null
          leads: number
          leads_30d: number
          members: number
          name: string
          open_deals: number
          open_value: number
          owner_email: string | null
          owner_last_sign_in_at: string | null
          owner_name: string | null
          plan: string
          whatsapp_connected: boolean
          won_deals_30d: number
          currency: string
        }[]
      }
      platform_active_workspace: { Args: never; Returns: string | null }
      platform_enter: { Args: { p_workspace_id: string }; Returns: string }
      platform_exit: { Args: never; Returns: undefined }
      platform_is_admin: { Args: never; Returns: boolean }
      platform_set_plan: {
        Args: {
          p_expires_on?: string | null
          p_note?: string | null
          p_plan: string
          p_reason: string
          p_seen_event?: number | null
          p_workspace_id: string
        }
        Returns: string
      }
      platform_today: { Args: never; Returns: string }
      platform_visible_profile_ids: { Args: never; Returns: string[] }
      route_new_conversation: {
        Args: {
          p_contact_name?: string | null
          p_conversation_id: string
          p_existing_lead_id?: string | null
          p_instagram?: string | null
          p_phone?: string | null
        }
        Returns: Json
      }
      user_can_own_deals_in: {
        Args: { p_pipeline_id: string; p_user_id: string; p_workspace_id: string }
        Returns: boolean
      }
    }
    Enums: {
      activity_type: "call" | "email" | "meeting" | "note"
      channel_provider: "instagram" | "whatsapp_zapi" | "whatsapp_cloud" | "whatsapp_waha"
      channel_status: "connected" | "disconnected" | "error"
      conversation_status: "open" | "resolved" | "pending"
      custom_field_entity: "contact" | "company" | "deal"
      custom_field_type:
        | "text"
        | "number"
        | "monetary"
        | "date"
        | "datetime"
        | "phone"
        | "email"
        | "url"
        | "select"
        | "multi_select"
        | "textarea"
        | "checkbox"
      deal_history_event:
        | "stage_change"
        | "activity_completed"
        | "status_change"
        | "owner_change"
        | "note_added"
        | "contact_updated"
        | "company_updated"
        | "field_updated"
        | "deal_created"
        | "playbook_applied"
        | "activity_created"
        | "activity_updated"
      lead_status:
        | "new"
        | "contacted"
        | "proposal"
        | "negotiation"
        | "won"
        | "lost"
      member_role: "admin" | "member"
      message_content_type: "text" | "image" | "audio" | "video" | "document"
      message_direction: "inbound" | "outbound"
      message_sender_type: "contact" | "agent"
      message_status: "sent" | "delivered" | "read" | "failed"
      playbook_activity_type:
        | "call"
        | "email"
        | "whatsapp"
        | "instagram"
        | "meeting"
        | "task"
        | "social"
        | "proposal"
        | "closure"
      workspace_plan: "free" | "pro"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
      activity_type: ["call", "email", "meeting", "note"],
      channel_provider: ["instagram", "whatsapp_zapi", "whatsapp_cloud", "whatsapp_waha"],
      channel_status: ["connected", "disconnected", "error"],
      conversation_status: ["open", "resolved", "pending"],
      custom_field_entity: ["contact", "company", "deal"],
      custom_field_type: [
        "text",
        "number",
        "monetary",
        "date",
        "datetime",
        "phone",
        "email",
        "url",
        "select",
        "multi_select",
        "textarea",
        "checkbox",
      ],
      deal_history_event: [
        "stage_change",
        "activity_completed",
        "status_change",
        "owner_change",
        "note_added",
        "contact_updated",
        "company_updated",
        "field_updated",
        "deal_created",
        "playbook_applied",
        "activity_created",
        "activity_updated",
      ],
      lead_status: [
        "new",
        "contacted",
        "proposal",
        "negotiation",
        "won",
        "lost",
      ],
      member_role: ["admin", "member"],
      message_content_type: ["text", "image", "audio", "video", "document"],
      message_direction: ["inbound", "outbound"],
      message_sender_type: ["contact", "agent"],
      message_status: ["sent", "delivered", "read", "failed"],
      playbook_activity_type: [
        "call",
        "email",
        "whatsapp",
        "instagram",
        "meeting",
        "task",
        "social",
        "proposal",
        "closure",
      ],
      workspace_plan: ["free", "pro"],
    },
  },
} as const

export type Profile = Database['public']['Tables']['profiles']['Row']
export type Workspace = Database['public']['Tables']['workspaces']['Row']
export type WorkspaceMember = Database['public']['Tables']['workspace_members']['Row']
export type Lead = Database['public']['Tables']['leads']['Row']
export type InsertLead = Database['public']['Tables']['leads']['Insert']
export type UpdateLead = Database['public']['Tables']['leads']['Update']
export type Contact = Database['public']['Tables']['leads']['Row']
export type LeadConversion = Database['public']['Tables']['lead_conversions']['Row']
export type Company = Database['public']['Tables']['companies']['Row']
export type InsertCompany = Database['public']['Tables']['companies']['Insert']
export type UpdateCompany = Database['public']['Tables']['companies']['Update']
export type Deal = Database['public']['Tables']['deals']['Row']
export type InsertDeal = Database['public']['Tables']['deals']['Insert']
export type UpdateDeal = Database['public']['Tables']['deals']['Update']
export type Activity = Database['public']['Tables']['activities']['Row']
export type Pipeline = Database['public']['Tables']['pipelines']['Row']
export type PipelineStage = Database['public']['Tables']['pipeline_stages']['Row']
export type PipelineStageActivity = Database['public']['Tables']['pipeline_stage_activities']['Row']
export type DealActivity = Database['public']['Tables']['deal_activities']['Row']
export type DealHistory = Database['public']['Tables']['deal_history']['Row']
export type Playbook = Database['public']['Tables']['playbooks']['Row']
export type PlaybookActivity = Database['public']['Tables']['playbook_activities']['Row']
export type PlaybookActivityType = Database['public']['Enums']['playbook_activity_type']
export type CustomFieldDefinition = Database['public']['Tables']['custom_field_definitions']['Row']
export type CustomFieldValue = Database['public']['Tables']['custom_field_values']['Row']
export type CustomFieldEntity = Database['public']['Enums']['custom_field_entity']
export type CustomFieldType = Database['public']['Enums']['custom_field_type']
export type Dashboard = Database['public']['Tables']['dashboards']['Row']
export type DashboardWidget = Database['public']['Tables']['dashboard_widgets']['Row']

export type ChannelConnection = Database['public']['Tables']['channel_connections']['Row']
export type Conversation = Database['public']['Tables']['conversations']['Row']
export type Message = Database['public']['Tables']['messages']['Row']
export type ChannelProvider = Database['public']['Enums']['channel_provider']
export type ChannelStatus = Database['public']['Enums']['channel_status']
export type ConversationStatus = Database['public']['Enums']['conversation_status']

export type PipelineMember = Database['public']['Tables']['pipeline_members']['Row']
