
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "agent_audit_log": {
                  Row: {
                    "affected": NonNullable<Json>,"created_at": string,"deleted_at": string | null,"id": string,"input": NonNullable<Json>,"token_id": string | null,"tool": string,"undo": Json | null,"undone_at": string | null,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "affected"?: NonNullable<Json>,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"input"?: NonNullable<Json>,"token_id"?: string | null,"tool": string,"undo"?: Json | null,"undone_at"?: string | null,"updated_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "affected"?: NonNullable<Json>,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"input"?: NonNullable<Json>,"token_id"?: string | null,"tool"?: string,"undo"?: Json | null,"undone_at"?: string | null,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agent_audit_log_token_id_fkey"
      columns: ["token_id"]
isOneToOne: false
      referencedRelation: "api_tokens"
      referencedColumns: ["id"]
    }
                  ]
                },"api_tokens": {
                  Row: {
                    "created_at": string,"deleted_at": string | null,"expires_at": string | null,"id": string,"last_used_at": string | null,"name": string,"revoked_at": string | null,"scope": string,"token_hash": string,"token_prefix": string,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deleted_at"?: string | null,"expires_at"?: string | null,"id"?: string,"last_used_at"?: string | null,"name": string,"revoked_at"?: string | null,"scope": string,"token_hash": string,"token_prefix": string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"deleted_at"?: string | null,"expires_at"?: string | null,"id"?: string,"last_used_at"?: string | null,"name"?: string,"revoked_at"?: string | null,"scope"?: string,"token_hash"?: string,"token_prefix"?: string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"categories": {
                  Row: {
                    "color": string | null,"created_at": string,"deleted_at": string | null,"id": string,"name": string,"sort_order": number,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "color"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"name": string,"sort_order"?: number,"updated_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "color"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"name"?: string,"sort_order"?: number,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"day_metrics": {
                  Row: {
                    "created_at": string,"day_id": string,"deleted_at": string | null,"id": string,"sleep_hours": number | null,"sleep_quality": number | null,"steps": number | null,"updated_at": string | null,"user_id": string,"water_ml": number | null,"weight_kg": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"day_id": string,"deleted_at"?: string | null,"id"?: string,"sleep_hours"?: number | null,"sleep_quality"?: number | null,"steps"?: number | null,"updated_at"?: string | null,"user_id"?: string,"water_ml"?: number | null,"weight_kg"?: number | null
                  }
                  Update: {
                    "created_at"?: string,"day_id"?: string,"deleted_at"?: string | null,"id"?: string,"sleep_hours"?: number | null,"sleep_quality"?: number | null,"steps"?: number | null,"updated_at"?: string | null,"user_id"?: string,"water_ml"?: number | null,"weight_kg"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "day_metrics_day_id_fkey"
      columns: ["day_id"]
isOneToOne: true
      referencedRelation: "daily_summary"
      referencedColumns: ["day_id"]
    },{
      foreignKeyName: "day_metrics_day_id_fkey"
      columns: ["day_id"]
isOneToOne: true
      referencedRelation: "days"
      referencedColumns: ["id"]
    }
                  ]
                },"days": {
                  Row: {
                    "closed_at": string | null,"created_at": string,"date": string,"deleted_at": string | null,"energy": number | null,"gym_skip_reason": string | null,"gym_status": string | null,"id": string,"mood": number | null,"reflection_bad": string | null,"reflection_change": string | null,"reflection_well": string | null,"score": number | null,"status": string,"updated_at": string | null,"user_id": string,"verdict_didnt": string | null,"verdict_worked": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "closed_at"?: string | null,"created_at"?: string,"date": string,"deleted_at"?: string | null,"energy"?: number | null,"gym_skip_reason"?: string | null,"gym_status"?: string | null,"id"?: string,"mood"?: number | null,"reflection_bad"?: string | null,"reflection_change"?: string | null,"reflection_well"?: string | null,"score"?: number | null,"status"?: string,"updated_at"?: string | null,"user_id"?: string,"verdict_didnt"?: string | null,"verdict_worked"?: string | null
                  }
                  Update: {
                    "closed_at"?: string | null,"created_at"?: string,"date"?: string,"deleted_at"?: string | null,"energy"?: number | null,"gym_skip_reason"?: string | null,"gym_status"?: string | null,"id"?: string,"mood"?: number | null,"reflection_bad"?: string | null,"reflection_change"?: string | null,"reflection_well"?: string | null,"score"?: number | null,"status"?: string,"updated_at"?: string | null,"user_id"?: string,"verdict_didnt"?: string | null,"verdict_worked"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"exercises": {
                  Row: {
                    "created_at": string,"deleted_at": string | null,"id": string,"met": number,"muscle_group": string | null,"name": string,"type": string,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deleted_at"?: string | null,"id"?: string,"met"?: number,"muscle_group"?: string | null,"name": string,"type"?: string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"deleted_at"?: string | null,"id"?: string,"met"?: number,"muscle_group"?: string | null,"name"?: string,"type"?: string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"foods": {
                  Row: {
                    "barcode": string | null,"carbs_g": number | null,"created_at": string,"deleted_at": string | null,"fat_g": number | null,"id": string,"is_combo": boolean,"kcal": number,"name": string,"protein_g": number,"serving_desc": string | null,"source": string,"updated_at": string | null,"use_count": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "barcode"?: string | null,"carbs_g"?: number | null,"created_at"?: string,"deleted_at"?: string | null,"fat_g"?: number | null,"id"?: string,"is_combo"?: boolean,"kcal": number,"name": string,"protein_g": number,"serving_desc"?: string | null,"source"?: string,"updated_at"?: string | null,"use_count"?: number,"user_id"?: string
                  }
                  Update: {
                    "barcode"?: string | null,"carbs_g"?: number | null,"created_at"?: string,"deleted_at"?: string | null,"fat_g"?: number | null,"id"?: string,"is_combo"?: boolean,"kcal"?: number,"name"?: string,"protein_g"?: number,"serving_desc"?: string | null,"source"?: string,"updated_at"?: string | null,"use_count"?: number,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"habit_logs": {
                  Row: {
                    "created_at": string,"day_id": string,"deleted_at": string | null,"done": boolean,"habit_id": string,"id": string,"updated_at": string | null,"user_id": string,"value": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"day_id": string,"deleted_at"?: string | null,"done"?: boolean,"habit_id": string,"id"?: string,"updated_at"?: string | null,"user_id"?: string,"value"?: number | null
                  }
                  Update: {
                    "created_at"?: string,"day_id"?: string,"deleted_at"?: string | null,"done"?: boolean,"habit_id"?: string,"id"?: string,"updated_at"?: string | null,"user_id"?: string,"value"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "habit_logs_day_id_fkey"
      columns: ["day_id"]
isOneToOne: false
      referencedRelation: "daily_summary"
      referencedColumns: ["day_id"]
    },{
      foreignKeyName: "habit_logs_day_id_fkey"
      columns: ["day_id"]
isOneToOne: false
      referencedRelation: "days"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "habit_logs_habit_id_fkey"
      columns: ["habit_id"]
isOneToOne: false
      referencedRelation: "habits"
      referencedColumns: ["id"]
    }
                  ]
                },"habits": {
                  Row: {
                    "active": boolean,"created_at": string,"deleted_at": string | null,"id": string,"name": string,"target": string | null,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"name": string,"target"?: string | null,"updated_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"name"?: string,"target"?: string | null,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"meal_items": {
                  Row: {
                    "carbs_g": number | null,"created_at": string,"deleted_at": string | null,"fat_g": number | null,"food_id": string | null,"id": string,"kcal": number,"meal_id": string,"name": string,"protein_g": number,"quantity": number,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "carbs_g"?: number | null,"created_at"?: string,"deleted_at"?: string | null,"fat_g"?: number | null,"food_id"?: string | null,"id"?: string,"kcal": number,"meal_id": string,"name": string,"protein_g": number,"quantity"?: number,"updated_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "carbs_g"?: number | null,"created_at"?: string,"deleted_at"?: string | null,"fat_g"?: number | null,"food_id"?: string | null,"id"?: string,"kcal"?: number,"meal_id"?: string,"name"?: string,"protein_g"?: number,"quantity"?: number,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "meal_items_food_id_fkey"
      columns: ["food_id"]
isOneToOne: false
      referencedRelation: "foods"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "meal_items_meal_id_fkey"
      columns: ["meal_id"]
isOneToOne: false
      referencedRelation: "meals"
      referencedColumns: ["id"]
    }
                  ]
                },"meals": {
                  Row: {
                    "created_at": string,"day_id": string,"deleted_at": string | null,"eaten_at": string | null,"id": string,"is_planned": boolean,"note": string | null,"type": string,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"day_id": string,"deleted_at"?: string | null,"eaten_at"?: string | null,"id"?: string,"is_planned"?: boolean,"note"?: string | null,"type": string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"day_id"?: string,"deleted_at"?: string | null,"eaten_at"?: string | null,"id"?: string,"is_planned"?: boolean,"note"?: string | null,"type"?: string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "meals_day_id_fkey"
      columns: ["day_id"]
isOneToOne: false
      referencedRelation: "daily_summary"
      referencedColumns: ["day_id"]
    },{
      foreignKeyName: "meals_day_id_fkey"
      columns: ["day_id"]
isOneToOne: false
      referencedRelation: "days"
      referencedColumns: ["id"]
    }
                  ]
                },"notes": {
                  Row: {
                    "body_md": string,"created_at": string,"deleted_at": string | null,"entity_id": string,"entity_type": string,"id": string,"search": unknown,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body_md"?: string,"created_at"?: string,"deleted_at"?: string | null,"entity_id": string,"entity_type": string,"id"?: string,"search"?: never,"updated_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "body_md"?: string,"created_at"?: string,"deleted_at"?: string | null,"entity_id"?: string,"entity_type"?: string,"id"?: string,"search"?: never,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"offline_ops": {
                  Row: {
                    "created_at": string,"kind": string,"op_id": string,"result": Json | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"kind": string,"op_id": string,"result"?: Json | null,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"kind"?: string,"op_id"?: string,"result"?: Json | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"photos": {
                  Row: {
                    "bytes": number | null,"caption": string | null,"created_at": string,"deleted_at": string | null,"entity_id": string,"entity_type": string,"height": number | null,"id": string,"storage_path": string,"taken_at": string | null,"thumb_path": string | null,"updated_at": string | null,"user_id": string,"width": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bytes"?: number | null,"caption"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"entity_id": string,"entity_type": string,"height"?: number | null,"id"?: string,"storage_path": string,"taken_at"?: string | null,"thumb_path"?: string | null,"updated_at"?: string | null,"user_id"?: string,"width"?: number | null
                  }
                  Update: {
                    "bytes"?: number | null,"caption"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"entity_id"?: string,"entity_type"?: string,"height"?: number | null,"id"?: string,"storage_path"?: string,"taken_at"?: string | null,"thumb_path"?: string | null,"updated_at"?: string | null,"user_id"?: string,"width"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"day_start_hour": number,"deleted_at": string | null,"display_name": string | null,"height_cm": number | null,"id": string,"kcal_target": number | null,"photo_ai_enabled": boolean,"protein_target_g": number | null,"role": string,"score_weights": NonNullable<Json>,"timezone": string,"updated_at": string | null,"water_target_ml": number | null,"weight_kg": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"day_start_hour"?: number,"deleted_at"?: string | null,"display_name"?: string | null,"height_cm"?: number | null,"id": string,"kcal_target"?: number | null,"photo_ai_enabled"?: boolean,"protein_target_g"?: number | null,"role"?: string,"score_weights"?: NonNullable<Json>,"timezone"?: string,"updated_at"?: string | null,"water_target_ml"?: number | null,"weight_kg"?: number | null
                  }
                  Update: {
                    "created_at"?: string,"day_start_hour"?: number,"deleted_at"?: string | null,"display_name"?: string | null,"height_cm"?: number | null,"id"?: string,"kcal_target"?: number | null,"photo_ai_enabled"?: boolean,"protein_target_g"?: number | null,"role"?: string,"score_weights"?: NonNullable<Json>,"timezone"?: string,"updated_at"?: string | null,"water_target_ml"?: number | null,"weight_kg"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"recurring_rules": {
                  Row: {
                    "active": boolean,"category_id": string | null,"created_at": string,"days_of_week": (number)[],"deleted_at": string | null,"est_minutes": number | null,"id": string,"planned_start": string | null,"title": string,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"category_id"?: string | null,"created_at"?: string,"days_of_week"?: (number)[],"deleted_at"?: string | null,"est_minutes"?: number | null,"id"?: string,"planned_start"?: string | null,"title": string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "active"?: boolean,"category_id"?: string | null,"created_at"?: string,"days_of_week"?: (number)[],"deleted_at"?: string | null,"est_minutes"?: number | null,"id"?: string,"planned_start"?: string | null,"title"?: string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "recurring_rules_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    }
                  ]
                },"spend_categories": {
                  Row: {
                    "color": string | null,"created_at": string,"deleted_at": string | null,"id": string,"name": string,"sort_order": number,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "color"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"name": string,"sort_order"?: number,"updated_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "color"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"name"?: string,"sort_order"?: number,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"spends": {
                  Row: {
                    "amount_paise": number,"category_id": string | null,"created_at": string,"day_id": string,"deleted_at": string | null,"id": string,"note": string | null,"spent_at": string,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_paise": number,"category_id"?: string | null,"created_at"?: string,"day_id": string,"deleted_at"?: string | null,"id"?: string,"note"?: string | null,"spent_at"?: string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "amount_paise"?: number,"category_id"?: string | null,"created_at"?: string,"day_id"?: string,"deleted_at"?: string | null,"id"?: string,"note"?: string | null,"spent_at"?: string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "spends_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "spend_categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "spends_day_id_fkey"
      columns: ["day_id"]
isOneToOne: false
      referencedRelation: "daily_summary"
      referencedColumns: ["day_id"]
    },{
      foreignKeyName: "spends_day_id_fkey"
      columns: ["day_id"]
isOneToOne: false
      referencedRelation: "days"
      referencedColumns: ["id"]
    }
                  ]
                },"taggings": {
                  Row: {
                    "created_at": string,"deleted_at": string | null,"entity_id": string,"entity_type": string,"id": string,"tag_id": string,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deleted_at"?: string | null,"entity_id": string,"entity_type": string,"id"?: string,"tag_id": string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"deleted_at"?: string | null,"entity_id"?: string,"entity_type"?: string,"id"?: string,"tag_id"?: string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "taggings_tag_id_fkey"
      columns: ["tag_id"]
isOneToOne: false
      referencedRelation: "tags"
      referencedColumns: ["id"]
    }
                  ]
                },"tags": {
                  Row: {
                    "created_at": string,"deleted_at": string | null,"id": string,"name": string,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deleted_at"?: string | null,"id"?: string,"name": string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"deleted_at"?: string | null,"id"?: string,"name"?: string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"tasks": {
                  Row: {
                    "carried_from_task_id": string | null,"carry_count": number,"category_id": string | null,"completed_at": string | null,"created_at": string,"day_id": string,"deleted_at": string | null,"est_minutes": number | null,"id": string,"is_unplanned": boolean,"planned_end": string | null,"planned_start": string | null,"priority": number,"recurring_rule_id": string | null,"skip_reason": string | null,"sort_order": number,"status": string,"title": string,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "carried_from_task_id"?: string | null,"carry_count"?: number,"category_id"?: string | null,"completed_at"?: string | null,"created_at"?: string,"day_id": string,"deleted_at"?: string | null,"est_minutes"?: number | null,"id"?: string,"is_unplanned"?: boolean,"planned_end"?: string | null,"planned_start"?: string | null,"priority"?: number,"recurring_rule_id"?: string | null,"skip_reason"?: string | null,"sort_order"?: number,"status"?: string,"title": string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "carried_from_task_id"?: string | null,"carry_count"?: number,"category_id"?: string | null,"completed_at"?: string | null,"created_at"?: string,"day_id"?: string,"deleted_at"?: string | null,"est_minutes"?: number | null,"id"?: string,"is_unplanned"?: boolean,"planned_end"?: string | null,"planned_start"?: string | null,"priority"?: number,"recurring_rule_id"?: string | null,"skip_reason"?: string | null,"sort_order"?: number,"status"?: string,"title"?: string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tasks_carried_from_task_id_fkey"
      columns: ["carried_from_task_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tasks_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tasks_day_id_fkey"
      columns: ["day_id"]
isOneToOne: false
      referencedRelation: "daily_summary"
      referencedColumns: ["day_id"]
    },{
      foreignKeyName: "tasks_day_id_fkey"
      columns: ["day_id"]
isOneToOne: false
      referencedRelation: "days"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tasks_recurring_rule_id_fkey"
      columns: ["recurring_rule_id"]
isOneToOne: false
      referencedRelation: "recurring_rules"
      referencedColumns: ["id"]
    }
                  ]
                },"time_entries": {
                  Row: {
                    "created_at": string,"day_id": string,"deleted_at": string | null,"ended_at": string | null,"id": string,"note": string | null,"started_at": string,"task_id": string | null,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"day_id": string,"deleted_at"?: string | null,"ended_at"?: string | null,"id"?: string,"note"?: string | null,"started_at": string,"task_id"?: string | null,"updated_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"day_id"?: string,"deleted_at"?: string | null,"ended_at"?: string | null,"id"?: string,"note"?: string | null,"started_at"?: string,"task_id"?: string | null,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "time_entries_day_id_fkey"
      columns: ["day_id"]
isOneToOne: false
      referencedRelation: "daily_summary"
      referencedColumns: ["day_id"]
    },{
      foreignKeyName: "time_entries_day_id_fkey"
      columns: ["day_id"]
isOneToOne: false
      referencedRelation: "days"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "time_entries_task_id_fkey"
      columns: ["task_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id"]
    }
                  ]
                },"tracker_values": {
                  Row: {
                    "created_at": string,"day_id": string,"deleted_at": string | null,"id": string,"tracker_id": string,"updated_at": string | null,"user_id": string,"value_bool": boolean | null,"value_num": number | null,"value_text": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"day_id": string,"deleted_at"?: string | null,"id"?: string,"tracker_id": string,"updated_at"?: string | null,"user_id"?: string,"value_bool"?: boolean | null,"value_num"?: number | null,"value_text"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"day_id"?: string,"deleted_at"?: string | null,"id"?: string,"tracker_id"?: string,"updated_at"?: string | null,"user_id"?: string,"value_bool"?: boolean | null,"value_num"?: number | null,"value_text"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "tracker_values_day_id_fkey"
      columns: ["day_id"]
isOneToOne: false
      referencedRelation: "daily_summary"
      referencedColumns: ["day_id"]
    },{
      foreignKeyName: "tracker_values_day_id_fkey"
      columns: ["day_id"]
isOneToOne: false
      referencedRelation: "days"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tracker_values_tracker_id_fkey"
      columns: ["tracker_id"]
isOneToOne: false
      referencedRelation: "trackers"
      referencedColumns: ["id"]
    }
                  ]
                },"trackers": {
                  Row: {
                    "active": boolean,"created_at": string,"deleted_at": string | null,"id": string,"name": string,"type": string,"unit": string | null,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"name": string,"type": string,"unit"?: string | null,"updated_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"name"?: string,"type"?: string,"unit"?: string | null,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"workout_sets": {
                  Row: {
                    "avg_hr": number | null,"created_at": string,"deleted_at": string | null,"distance_km": number | null,"duration_s": number | null,"exercise_id": string,"id": string,"reps": number | null,"rpe": number | null,"set_no": number,"updated_at": string | null,"user_id": string,"weight_kg": number | null,"workout_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "avg_hr"?: number | null,"created_at"?: string,"deleted_at"?: string | null,"distance_km"?: number | null,"duration_s"?: number | null,"exercise_id": string,"id"?: string,"reps"?: number | null,"rpe"?: number | null,"set_no": number,"updated_at"?: string | null,"user_id"?: string,"weight_kg"?: number | null,"workout_id": string
                  }
                  Update: {
                    "avg_hr"?: number | null,"created_at"?: string,"deleted_at"?: string | null,"distance_km"?: number | null,"duration_s"?: number | null,"exercise_id"?: string,"id"?: string,"reps"?: number | null,"rpe"?: number | null,"set_no"?: number,"updated_at"?: string | null,"user_id"?: string,"weight_kg"?: number | null,"workout_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workout_sets_exercise_id_fkey"
      columns: ["exercise_id"]
isOneToOne: false
      referencedRelation: "exercises"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workout_sets_workout_id_fkey"
      columns: ["workout_id"]
isOneToOne: false
      referencedRelation: "workouts"
      referencedColumns: ["id"]
    }
                  ]
                },"workout_template_items": {
                  Row: {
                    "created_at": string,"default_reps": number | null,"default_sets": number | null,"deleted_at": string | null,"exercise_id": string,"id": string,"position": number,"template_id": string,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"default_reps"?: number | null,"default_sets"?: number | null,"deleted_at"?: string | null,"exercise_id": string,"id"?: string,"position"?: number,"template_id": string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"default_reps"?: number | null,"default_sets"?: number | null,"deleted_at"?: string | null,"exercise_id"?: string,"id"?: string,"position"?: number,"template_id"?: string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workout_template_items_exercise_id_fkey"
      columns: ["exercise_id"]
isOneToOne: false
      referencedRelation: "exercises"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workout_template_items_template_id_fkey"
      columns: ["template_id"]
isOneToOne: false
      referencedRelation: "workout_templates"
      referencedColumns: ["id"]
    }
                  ]
                },"workout_templates": {
                  Row: {
                    "created_at": string,"deleted_at": string | null,"id": string,"name": string,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deleted_at"?: string | null,"id"?: string,"name": string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"deleted_at"?: string | null,"id"?: string,"name"?: string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"workouts": {
                  Row: {
                    "created_at": string,"day_id": string,"deleted_at": string | null,"ended_at": string | null,"id": string,"is_planned": boolean,"kcal_estimate": number | null,"kcal_override": number | null,"notes": string | null,"rpe": number | null,"started_at": string | null,"template_id": string | null,"type": string,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"day_id": string,"deleted_at"?: string | null,"ended_at"?: string | null,"id"?: string,"is_planned"?: boolean,"kcal_estimate"?: number | null,"kcal_override"?: number | null,"notes"?: string | null,"rpe"?: number | null,"started_at"?: string | null,"template_id"?: string | null,"type"?: string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"day_id"?: string,"deleted_at"?: string | null,"ended_at"?: string | null,"id"?: string,"is_planned"?: boolean,"kcal_estimate"?: number | null,"kcal_override"?: number | null,"notes"?: string | null,"rpe"?: number | null,"started_at"?: string | null,"template_id"?: string | null,"type"?: string,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workouts_day_id_fkey"
      columns: ["day_id"]
isOneToOne: false
      referencedRelation: "daily_summary"
      referencedColumns: ["day_id"]
    },{
      foreignKeyName: "workouts_day_id_fkey"
      columns: ["day_id"]
isOneToOne: false
      referencedRelation: "days"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workouts_template_id_fkey"
      columns: ["template_id"]
isOneToOne: false
      referencedRelation: "workout_templates"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "daily_summary": {
                  Row: {
                    "closed_at": string | null,"date": string,"day_id": string,"energy": number | null,"gym_status": string | null,"habits_done": number | null,"habits_total": number | null,"kcal_burned": number | null,"kcal_in": number | null,"minutes_by_category": Json | null,"minutes_tracked": number | null,"mood": number | null,"net_kcal": number | null,"protein_g": number | null,"score": number | null,"status": string,"tasks_done": number | null,"tasks_planned": number | null,"tasks_skipped": number | null,"tasks_unplanned": number | null,"user_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "add_water":
{ Args: { "p_day_id": string,"p_delta": number }; Returns: number
                           },
"agent_rate_hit":
{ Args: { "p_limit"?: number,"p_token_id": string }; Returns: {
              "allowed": boolean,"reset_at": string,"used": number
            }[]
                           },
"ensure_day":
{ Args: { "p_date": string }; Returns: {
              "closed_at": string | null,
"created_at": string,
"date": string,
"deleted_at": string | null,
"energy": number | null,
"gym_skip_reason": string | null,
"gym_status": string | null,
"id": string,
"mood": number | null,
"reflection_bad": string | null,
"reflection_change": string | null,
"reflection_well": string | null,
"score": number | null,
"status": string,
"updated_at": string | null,
"user_id": string,
"verdict_didnt": string | null,
"verdict_worked": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "days"
        isOneToOne: true
        isSetofReturn: false
      } },
"ensure_day_for":
{ Args: { "p_date": string,"p_user_id": string }; Returns: {
              "closed_at": string | null,
"created_at": string,
"date": string,
"deleted_at": string | null,
"energy": number | null,
"gym_skip_reason": string | null,
"gym_status": string | null,
"id": string,
"mood": number | null,
"reflection_bad": string | null,
"reflection_change": string | null,
"reflection_well": string | null,
"score": number | null,
"status": string,
"updated_at": string | null,
"user_id": string,
"verdict_didnt": string | null,
"verdict_worked": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "days"
        isOneToOne: true
        isSetofReturn: false
      } },
"get_insights":
{ Args: { "p_from": string,"p_to": string,"p_user_id": string }; Returns: Json
                           },
"get_spend_insights":
{ Args: { "p_from": string,"p_to": string,"p_user_id": string }; Returns: Json
                           },
"health_check":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"history_filter_days":
{ Args: { "p_from"?: string,"p_gym"?: boolean,"p_mood_max"?: number,"p_mood_min"?: number,"p_tag"?: string,"p_to"?: string,"p_user_id": string }; Returns: {
              "date": string,"day_id": string,"mood": number,"score": number
            }[]
                           },
"import_user_data":
{ Args: { "p_mode"?: string,"p_tables": Json }; Returns: Json
                           },
"photo_ai_hit":
{ Args: { "p_day": string,"p_limit"?: number,"p_user_id": string }; Returns: {
              "allowed": boolean,"used": number
            }[]
                           },
"recompute_day_score":
{ Args: { "p_day_id": string }; Returns: number
                           },
"record_offline_op":
{ Args: { "p_kind": string,"p_op_id": string,"p_result": Json }; Returns: undefined
                           },
"search_history":
{ Args: { "p_from"?: string,"p_gym"?: boolean,"p_limit"?: number,"p_mood_max"?: number,"p_mood_min"?: number,"p_query": string,"p_tag"?: string,"p_to"?: string,"p_user_id": string }; Returns: {
              "date": string,"day_id": string,"entity_id": string,"kind": string,"meal_id": string,"rank": number,"snippet": string
            }[]
                           },
"usage_stats":
{ Args: { "p_tables"?: boolean }; Returns: Json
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

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            
          }
        }
} as const
