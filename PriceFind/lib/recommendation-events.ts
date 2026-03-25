import { supabase } from '@/lib/supabase';

export type ProductEventType = 'view' | 'click' | 'add_list' | 'favorite' | 'purchase';

const SUPPORTED_EVENTS = new Set<ProductEventType>([
  'view',
  'click',
  'add_list',
  'favorite',
  'purchase',
]);

export async function trackProductEvent(
  userId: string | undefined,
  productId: number | undefined,
  eventType: ProductEventType
) {
  if (!userId || !productId || !SUPPORTED_EVENTS.has(eventType)) {
    return;
  }

  const { error } = await supabase.from('user_product_events').insert({
    user_id: userId,
    product_id: productId,
    event_type: eventType,
  });

  if (error) {
    console.error('Failed to track product event:', error);
  }
}
