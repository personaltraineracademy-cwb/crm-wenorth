import { z } from 'zod'
import { ACTIVITY_PRIORITIES, ACTIVITY_TYPES, optionalInstant, optionalText, requiredName, uuid } from '@/lib/api/schemas'

const activityFields = {
  activity_type: z.enum(ACTIVITY_TYPES),
  icon_key: optionalText(50),
  script: optionalText(10000),
  notes: optionalText(5000),
  day_offset: z.number().int().min(-3650).max(3650),
  order_index: z.number().int().min(0).max(10000),
  /** Instante ISO com fuso (a coluna é timestamptz). */
  due_date: optionalInstant,
  priority: z.enum(ACTIVITY_PRIORITIES),
  assigned_to: uuid.nullable(),
}

export const CreateActivitySchema = z
  .object({
    deal_id: uuid,
    title: requiredName(255),
    ...activityFields,
    activity_type: activityFields.activity_type.default('task'),
    day_offset: activityFields.day_offset.default(0),
    order_index: activityFields.order_index.default(0),
    priority: activityFields.priority.default('normal'),
    assigned_to: activityFields.assigned_to.optional(),
  })
  .strict()

export const UpdateActivitySchema = z
  .object({
    title: requiredName(255).optional(),
    activity_type: activityFields.activity_type.optional(),
    icon_key: activityFields.icon_key,
    script: activityFields.script,
    notes: activityFields.notes,
    day_offset: activityFields.day_offset.optional(),
    order_index: activityFields.order_index.optional(),
    due_date: activityFields.due_date,
    priority: activityFields.priority.optional(),
    assigned_to: activityFields.assigned_to.optional(),
  })
  .strict()
