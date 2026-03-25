import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View, FlatList, Image, Pressable, ActivityIndicator } from 'react-native';
import { useList } from '@/contexts/ListContext';
import { useEffect, useMemo, useState } from 'react';
import { useTheme } from '@/contexts/ThemeContext';
import { Colors } from '@/constants/theme';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Location from 'expo-location';
import { fetchStoreRecommendationForProducts, StoreRecommendation } from '@/utils/deal-insights';

export default function ListDetailScreen() {
  const { listId, listName } = useLocalSearchParams<{ listId: string; listName: string }>();
  const { currentList, loadListItems, removeItemFromList, toggleItemChecked, updateItemQuantity } = useList();
  const router = useRouter();
  const { colorScheme } = useTheme();
  const colors = Colors[colorScheme];
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [bestStore, setBestStore] = useState<StoreRecommendation | null>(null);
  const [storeLoading, setStoreLoading] = useState(false);
  const [storeRefreshing, setStoreRefreshing] = useState(false);
  const [shoppingMode, setShoppingMode] = useState(false);
  const [userLocation, setUserLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const numericListId = Number(listId);
  const activeList = currentList?.list_id === numericListId ? currentList : null;
  const recommendationKey = useMemo(
    () =>
      (activeList?.items || [])
        .map((item) => item.product_id)
        .filter(Boolean)
        .sort((a, b) => a - b)
        .join('|'),
    [activeList?.items]
  );
  const recommendationProductIds = useMemo(
    () =>
      Array.from(
        new Set((activeList?.items || []).map((item) => item.product_id).filter(Boolean))
      ),
    [activeList?.items]
  );

  useEffect(() => {
    if (numericListId) {
      loadListItems(numericListId);
    }
  }, [numericListId]);

  useEffect(() => {
    let isMounted = true;

    const loadUserLocation = async () => {
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (permission.status !== 'granted') {
          if (isMounted) setUserLocation(null);
          return;
        }

        const position =
          (await Location.getLastKnownPositionAsync()) ||
          (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));

        if (isMounted) {
          setUserLocation({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          });
        }
      } catch (error) {
        console.error('Error loading user location:', error);
        if (isMounted) setUserLocation(null);
      }
    };

    loadUserLocation();
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    let isMounted = true;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const loadRecommendation = async () => {
      if (recommendationProductIds.length === 0) {
        if (isMounted) setBestStore(null);
        if (isMounted) {
          setStoreLoading(false);
          setStoreRefreshing(false);
        }
        return;
      }

      if (isMounted) {
        if (bestStore) {
          setStoreRefreshing(true);
        } else {
          setStoreLoading(true);
        }
      }
      try {
        const recommendation = await fetchStoreRecommendationForProducts(recommendationProductIds, userLocation);
        if (isMounted) {
          setBestStore(recommendation);
        }
      } catch (error) {
        console.error('Error loading retailer recommendation:', error);
        if (isMounted) setBestStore(null);
      } finally {
        if (isMounted) {
          setStoreLoading(false);
          setStoreRefreshing(false);
        }
      }
    };

    timeoutId = setTimeout(loadRecommendation, 450);
    return () => {
      isMounted = false;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [recommendationKey, recommendationProductIds, userLocation]);

  const items = activeList?.items || [];
  const visibleItems = shoppingMode ? items.filter((item) => !item.is_checked) : items;
  const checkedCount = items.filter((item) => item.is_checked).length;
  const totalCount = items.length;
  const splitTotal = useMemo(
    () => items.reduce((sum, item) => sum + (item.product?.deal?.deal_price || 0) * item.quantity, 0),
    [items]
  );
  const oneStoreExtra = bestStore ? Math.max(bestStore.totalCost - splitTotal, 0) : 0;

  const renderListItem = ({ item }: { item: any }) => {
    const product = item.product;
    if (!product) return null;

    const hasDeal = Boolean(product.deal);
    const lineTotal = hasDeal ? (product.deal?.deal_price || 0) * item.quantity : 0;

    return (
      <View style={styles.listItem}>
        <Pressable
          style={styles.checkbox}
          onPress={() => toggleItemChecked(numericListId, item.item_id, !item.is_checked)}
        >
          <Ionicons
            name={item.is_checked ? 'checkmark-circle' : 'ellipse-outline'}
            size={28}
            color={item.is_checked ? '#10b981' : '#d1d5db'}
          />
        </Pressable>
        <Image
          source={{ uri: normalizeImageUrl(product.image_url) || 'https://via.placeholder.com/80' }}
          style={styles.itemImage}
          resizeMode="cover"
        />
        <View style={styles.itemInfo}>
          <Text style={[styles.itemName, item.is_checked && styles.itemNameChecked]} numberOfLines={2}>
            {product.name}
          </Text>
          
          {product.description ? (
            <Text style={styles.itemDescription} numberOfLines={2}>
              {product.description}
            </Text>
          ) : null}
          {hasDeal ? (
            <>
              <View style={styles.priceContainer}>
                <Text style={styles.itemPrice}>Rs {product.deal.deal_price.toFixed(0)}</Text>
                {product.deal.discount ? <Text style={styles.itemDiscount}>-{product.deal.discount.toFixed(0)}%</Text> : null}
              </View>
              <Text style={styles.storeText} numberOfLines={1}>
                {product.deal.supermarket_name || product.deal.retailer_name || 'Unknown retailer'}
              </Text>
              <Text style={styles.lineTotalText}>Item total: Rs {lineTotal.toFixed(0)}</Text>
            </>
          ) : (
            <Text style={styles.noDealText}>No current deal available</Text>
          )}
          <View style={styles.quantityRow}>
            <Pressable style={styles.quantityButton} onPress={() => updateItemQuantity(numericListId, item.item_id, item.quantity - 1)}>
              <Ionicons name="remove" size={16} color={colors.textPrimary} />
            </Pressable>
            <View style={styles.quantityPill}>
              <Text style={styles.quantityLabel}>QTY</Text>
              <Text style={styles.quantityValue}>{item.quantity}</Text>
            </View>
            <Pressable style={styles.quantityButton} onPress={() => updateItemQuantity(numericListId, item.item_id, item.quantity + 1)}>
              <Ionicons name="add" size={16} color={colors.textPrimary} />
            </Pressable>
          </View>
        </View>
        <Pressable style={styles.removeButton} onPress={() => removeItemFromList(numericListId, product.product_id)}>
          <Ionicons name="close-circle" size={24} color="#ef4444" />
        </Pressable>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <View style={styles.headerInfo}>
          <Text style={styles.heading}>{listName}</Text>
          {totalCount > 0 && <Text style={styles.progressText}>{checkedCount} of {totalCount} checked</Text>}
        </View>
      </View>

      <View style={styles.tripToolbar}>
        <Pressable style={[styles.tripModeButton, shoppingMode && styles.tripModeButtonActive]} onPress={() => setShoppingMode((value) => !value)}>
          <Ionicons name="walk-outline" size={16} color={shoppingMode ? '#fff' : '#111'} />
          <Text style={[styles.tripModeText, shoppingMode && styles.tripModeTextActive]}>{shoppingMode ? 'Shopping Mode On' : 'Shopping Mode'}</Text>
        </Pressable>
      </View>

      {totalCount > 0 ? (
        <View style={styles.summaryCard}>
          <Text style={styles.summaryTitle}>List Summary</Text>
          <Text style={styles.summaryText}>Best split total: Rs {splitTotal.toFixed(0)}</Text>
          {bestStore ? <Text style={styles.summaryText}>Best one-retailer total: Rs {bestStore.totalCost.toFixed(0)}</Text> : null}
          {bestStore && oneStoreExtra > 0 ? <Text style={styles.summaryText}>Extra cost if you buy from one retailer: Rs {oneStoreExtra.toFixed(0)}</Text> : null}
        </View>
      ) : null}

      {storeLoading && !bestStore ? (
        <View style={styles.recommendationLoading}>
          <ActivityIndicator size="small" color="#10b981" />
          <Text style={styles.recommendationLoadingText}>Finding the best retailer and nearest branch for your list...</Text>
        </View>
      ) : bestStore ? (
        <View style={styles.recommendationCard}>
          <View style={styles.recommendationHeader}>
            <Ionicons name="storefront" size={18} color="#10b981" />
            <Text style={styles.recommendationTitle}>Best retailer for this list</Text>
            {storeRefreshing ? <ActivityIndicator size="small" color="#10b981" style={styles.recommendationRefreshSpinner} /> : null}
          </View>
          <Text style={styles.recommendationStore}>{bestStore.retailerName}</Text>
          <Text style={styles.recommendationMeta}>Nearest branch: {bestStore.supermarketName}</Text>
          <Text style={styles.recommendationMeta}>Estimated total: Rs {bestStore.totalCost.toFixed(0)} for {bestStore.itemCoverage}/{totalCount} items</Text>
          {bestStore.missingItems > 0 ? <Text style={styles.recommendationMeta}>{bestStore.missingItems} item(s) are not covered there</Text> : null}
          {bestStore.distanceKm !== undefined ? <Text style={styles.recommendationMeta}>Nearest branch is about {bestStore.distanceKm.toFixed(1)} km away</Text> : null}
        </View>
      ) : null}

      {!activeList ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#4f46e5" />
          <Text style={styles.loadingText}>Loading list...</Text>
        </View>
      ) : visibleItems.length === 0 ? (
        <View style={styles.emptyState}>
          <Ionicons name="cart-outline" size={80} color="#9aa0a6" />
          <Text style={styles.emptyTitle}>{shoppingMode ? 'Everything is checked off' : 'This list is empty'}</Text>
          <Text style={styles.emptySubtitle}>{shoppingMode ? 'Your shopping trip is ready to finish.' : 'Add products from the Home tab to start shopping'}</Text>
        </View>
      ) : (
        <FlatList
          data={visibleItems}
          keyExtractor={(item) => item.item_id.toString()}
          renderItem={renderListItem}
          contentContainerStyle={styles.listContent}
        />
      )}
    </View>
  );
}

function normalizeImageUrl(rawUrl?: string) {
  if (!rawUrl) return undefined;
  const cleaned = rawUrl.trim();
  if (!cleaned || cleaned.startsWith('data:')) return undefined;
  if (/^https?:\/\//i.test(cleaned)) return encodeURI(cleaned);
  if (cleaned.startsWith('//')) return encodeURI(`https:${cleaned}`);
  const supabaseBase = (process.env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
  if (!supabaseBase) return undefined;
  if (cleaned.startsWith('/storage/')) return encodeURI(`${supabaseBase}${cleaned}`);
  if (cleaned.startsWith('storage/')) return encodeURI(`${supabaseBase}/${cleaned}`);
  if (cleaned.startsWith('/')) return encodeURI(`${supabaseBase}${cleaned}`);
  return encodeURI(`${supabaseBase}/storage/v1/object/public/${cleaned}`);
}

const createStyles = (colors: typeof Colors.light) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.screenBackground, paddingTop: 48 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, marginBottom: 16 },
  backButton: { marginRight: 12, padding: 4 },
  headerInfo: { flex: 1 },
  heading: { fontSize: 24, fontWeight: '600', color: colors.textPrimary },
  progressText: { fontSize: 14, color: colors.textSecondary, marginTop: 4 },
  tripToolbar: { paddingHorizontal: 16, marginBottom: 12 },
  tripModeButton: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: colors.cardBackground, borderWidth: 1, borderColor: colors.cardBorder, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  tripModeButtonActive: { backgroundColor: colors.accentSecondary, borderColor: colors.accentSecondary },
  tripModeText: { fontSize: 13, fontWeight: '600', color: colors.textPrimary },
  tripModeTextActive: { color: '#fff' },
  summaryCard: { marginHorizontal: 16, marginBottom: 12, backgroundColor: colors.cardBackground, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: colors.cardBorder },
  summaryTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary, marginBottom: 6 },
  summaryText: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  recommendationLoading: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginBottom: 12 },
  recommendationLoadingText: { flex: 1, color: colors.textSecondary, fontSize: 13 },
  recommendationCard: { marginHorizontal: 16, marginBottom: 16, backgroundColor: `${colors.accentSecondary}14`, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: `${colors.accentSecondary}40` },
  recommendationHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 6, gap: 6 },
  recommendationTitle: { fontSize: 14, fontWeight: '700', color: colors.accentSecondary },
  recommendationRefreshSpinner: { marginLeft: 'auto' },
  recommendationStore: { fontSize: 18, fontWeight: '700', color: colors.textPrimary, marginBottom: 4 },
  recommendationMeta: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { marginTop: 12, fontSize: 14, color: colors.textSecondary },
  listContent: { paddingHorizontal: 16, paddingBottom: 32 },
  listItem: { backgroundColor: colors.cardBackground, borderRadius: 12, padding: 12, marginBottom: 12, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.cardBorder },
  checkbox: { marginRight: 8 },
  itemImage: { width: 72, height: 72, borderRadius: 8, backgroundColor: colors.surface, marginRight: 12 },
  itemInfo: { flex: 1 },
  itemName: { fontSize: 16, fontWeight: '600', color: colors.textPrimary, marginBottom: 4 },
  itemNameChecked: { textDecorationLine: 'line-through', color: '#9aa0a6' },
  itemBrand: { fontSize: 13, color: colors.textSecondary, marginBottom: 4 },
  itemDescription: { fontSize: 12, lineHeight: 17, color: colors.textMuted, marginBottom: 6 },
  priceContainer: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  itemPrice: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  itemDiscount: { marginLeft: 8, color: '#ff3366', fontWeight: '600', fontSize: 12 },
  storeText: { marginTop: 4, fontSize: 12, color: colors.textSecondary },
  lineTotalText: { marginTop: 4, fontSize: 12, fontWeight: '700', color: colors.accentSecondary },
  noDealText: { marginTop: 4, fontSize: 12, color: colors.textMuted },
  quantityRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  quantityButton: { width: 26, height: 26, borderRadius: 13, borderWidth: 1, borderColor: colors.cardBorder, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cardBackground },
  quantityPill: { minWidth: 56, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: `${colors.accentSecondary}14`, alignItems: 'center' },
  quantityLabel: { fontSize: 10, fontWeight: '700', letterSpacing: 0.4, color: colors.accentSecondary },
  quantityValue: { fontSize: 14, fontWeight: '800', color: colors.textPrimary, marginTop: 1 },
  removeButton: { padding: 8, marginLeft: 4 },
  emptyState: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingBottom: 100, paddingHorizontal: 32 },
  emptyTitle: { fontSize: 20, fontWeight: '600', color: colors.textPrimary, marginTop: 16, marginBottom: 8 },
  emptySubtitle: { fontSize: 14, color: colors.textSecondary, textAlign: 'center' },
});





