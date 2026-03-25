import {
  Alert,
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as Location from 'expo-location';
import { useFavourites } from '@/contexts/FavouritesContext';
import { useList } from '@/contexts/ListContext';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { Colors } from '@/constants/theme';
import { trackProductEvent } from '@/lib/recommendation-events';
import { savePriceAlert } from '@/utils/alerts';
import ProductComparisonModal from '@/components/ProductComparisonModal';

type RecommendedDeal = {
  product_id: number;
  product_name: string;
  category: string;
  brand?: string;
  image_url?: string;
  retailer: string;
  original_price: number;
  discounted_price: number;
  discount_percentage: number;
  retailer_id: number;
  supermarket_id?: number | null;
  supermarket_name: string;
  distance?: number;
  reason: string;
  strategy?: 'content_based' | 'collaborative' | 'hybrid' | 'cold_start';
  score: number;
  valid_from: string;
  valid_to: string;
};

const API_BASE = process.env.EXPO_PUBLIC_API_URL || 'https://be-beige.vercel.app';

const savingsFor = (item: RecommendedDeal) =>
  Math.max(0, Number(item.original_price || 0) - Number(item.discounted_price || 0));

const personalizedTagFor = (item: RecommendedDeal) => {
  const reason = String(item.reason || '').toLowerCase();
  if (reason.includes('past purchases')) return 'Based on your past purchases';
  if (reason.includes('saved')) return 'Based on your saved items';
  if (reason.includes('similar users')) return 'Frequently bought by similar users';
  if (reason.includes('shopping activity')) return 'Based on your shopping activity';
  if (reason.includes('preferences')) return 'Matched to your preferences';
  return 'Recommended for you';
};

const insightFor = (item: RecommendedDeal) => {
  const savings = savingsFor(item);
  if (item.discount_percentage > 0) {
    return `Price dropped ${Math.round(item.discount_percentage)}% this week`;
  }
  if (savings >= 75) return 'Lowest price in last 30 days';
  if (savings > 0) return `Save Rs ${Math.round(savings)} compared with regular price`;
  return 'Fresh deal to check this week';
};

export default function ForYouScreen() {
  const { user } = useAuth();
  const { addToFavourites, removeFromFavourites, isFavourite } = useFavourites();
  const { lists, addItemToList, removeFromList, isInList } = useList();
  const { colorScheme } = useTheme();
  const colors = Colors[colorScheme];
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [recommendations, setRecommendations] = useState<RecommendedDeal[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [location, setLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [listSelectionVisible, setListSelectionVisible] = useState(false);
  const [selectedRecommendation, setSelectedRecommendation] = useState<RecommendedDeal | null>(null);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [categoryFilterVisible, setCategoryFilterVisible] = useState(false);
  const [categorySearchQuery, setCategorySearchQuery] = useState('');
  const [comparisonModalVisible, setComparisonModalVisible] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState<number | null>(null);
  const [selectedComparisonProduct, setSelectedComparisonProduct] = useState<any>(null);
  const viewedProductIdsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status === 'granted') {
          const loc =
            (await Location.getLastKnownPositionAsync()) ||
            (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
          setLocation({ latitude: loc.coords.latitude, longitude: loc.coords.longitude });
        }
      } catch (err) {
        console.log('Location error:', err);
      }
    })();
  }, []);

  useEffect(() => {
    loadRecommendations();
  }, [user, location]);

  const fetchRecommendationSet = async (path: string) => {
    const response = await fetch(path);
    const responseText = await response.text();
    if (!response.ok) throw new Error(`Failed to load recommendations: ${response.status} - ${responseText}`);
    const data = JSON.parse(responseText);
    return data.recommendations || [];
  };

  const loadRecommendations = async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    try {
      setError(null);
      const params = new URLSearchParams({ user_id: user.id, limit: '20' });
      if (location) {
        params.append('latitude', location.latitude.toString());
        params.append('longitude', location.longitude.toString());
        params.append('max_distance', '10');
      }
      let items = await fetchRecommendationSet(`${API_BASE}/api/recommendations/for-you?${params}`);
      if (items.length === 0) items = await fetchRecommendationSet(`${API_BASE}/api/recommendations/trending?limit=20`);
      setRecommendations(items);
      const newViews = items.filter((item: RecommendedDeal) => !viewedProductIdsRef.current.has(item.product_id)).slice(0, 8);
      for (const item of newViews) {
        viewedProductIdsRef.current.add(item.product_id);
        trackProductEvent(user.id, item.product_id, 'view');
      }
    } catch (err: any) {
      console.error('Error loading recommendations:', err);
      setError(err?.message || 'Failed to load recommendations');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(recommendations.map((item) => item.category).filter(Boolean)))],
    [recommendations]
  );
  const filteredCategoryOptions = useMemo(() => {
    const query = categorySearchQuery.trim().toLowerCase();
    return query ? categories.filter((category) => category.toLowerCase().includes(query)) : categories;
  }, [categories, categorySearchQuery]);
  const filteredRecommendations = useMemo(
    () => (selectedCategory === 'All' ? recommendations : recommendations.filter((item) => item.category === selectedCategory)),
    [recommendations, selectedCategory]
  );

  const handleCardPress = (item: RecommendedDeal) => {
    if (user) trackProductEvent(user.id, item.product_id, 'click');
    setSelectedComparisonProduct({
      product_id: item.product_id,
      name: item.product_name,
      category: item.category,
      brand: item.brand,
      image_url: item.image_url,
    });
    setSelectedProductId(item.product_id);
    setComparisonModalVisible(true);
  };

  const renderRecommendation = ({ item }: { item: RecommendedDeal }) => {
    const savings = savingsFor(item);
    const isFav = isFavourite(item.product_id);
    const inList = isInList(item.product_id);

    return (
      <Pressable style={styles.card} onPress={() => handleCardPress(item)}>
        <View style={styles.cardTop}>
          {item.image_url ? (
            <Image source={{ uri: item.image_url }} style={styles.productImage} contentFit="cover" transition={200} />
          ) : (
            <View style={styles.productPlaceholder}>
              <Text style={styles.productPlaceholderText}>{item.product_name.slice(0, 2).toUpperCase()}</Text>
            </View>
          )}
          <View style={styles.cardBody}>
            <View style={styles.rowBetween}>
              <View style={styles.titleWrap}>
                <Text style={styles.cardTitle} numberOfLines={2}>{item.product_name}</Text>
              </View>
              <Pressable
                style={styles.iconButton}
                onPress={() =>
                  isFav
                    ? removeFromFavourites(item.product_id)
                    : addToFavourites({
                        product_id: item.product_id,
                        name: item.product_name,
                        category: item.category,
                        brand: item.brand,
                        image_url: item.image_url,
                        deal: {
                          deal_id: 0,
                          product_id: item.product_id,
                          retailer_id: item.retailer_id,
                          supermarket_id: item.supermarket_id ?? null,
                          deal_price: item.discounted_price,
                          original_price: item.original_price,
                          discount: item.discount_percentage,
                          start_date: item.valid_from,
                          end_date: item.valid_to,
                          retailer_name: item.retailer,
                          supermarket_name: item.supermarket_name,
                          product_name: item.product_name,
                          category: item.category,
                          brand: item.brand || null,
                        },
                      })
                }>
                <Ionicons name={isFav ? 'heart' : 'heart-outline'} size={18} color={isFav ? '#ff3366' : colors.textSecondary} />
              </Pressable>
            </View>

            <View style={styles.personalizedPill}>
              <Ionicons name="sparkles" size={12} color={colors.accentSecondary} />
              <Text style={styles.personalizedText}>{personalizedTagFor(item)}</Text>
            </View>

            <View style={styles.priceRow}>
              <View style={styles.priceBlock}>
                <Text style={styles.priceText}>Rs {item.discounted_price.toFixed(0)}</Text>
                <Text style={styles.oldPrice}>Rs {item.original_price.toFixed(0)}</Text>
              </View>
              <View style={styles.discountBadge}>
                <Text style={styles.discountText}>{Math.round(item.discount_percentage)}% OFF</Text>
              </View>
            </View>

            <View style={styles.valueStack}>
              <Text style={styles.savingsText}>Save Rs {Math.round(savings)}</Text>
            </View>
          </View>
        </View>

        <Text style={styles.insightText} numberOfLines={2}>{insightFor(item)}</Text>

        <View style={styles.metaRow}>
          <View style={styles.metaInline}>
            <Ionicons name="storefront-outline" size={13} color={colors.textSecondary} />
            <Text style={styles.metaInlineText}>{item.retailer}</Text>
          </View>
          <View style={styles.metaInline}>
            <Ionicons name="calendar-outline" size={13} color={colors.textSecondary} />
            <Text style={styles.metaInlineText}>
              {new Date(item.valid_to).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
            </Text>
          </View>
        </View>

        <View style={styles.actionRow}>
          <Pressable style={[styles.actionButton, styles.primaryButton]} onPress={() => inList ? removeFromList(item.product_id) : (setSelectedRecommendation(item), setListSelectionVisible(true))}>
            <Ionicons name={inList ? 'checkmark-circle' : 'add-circle-outline'} size={15} color="#fff" />
            <Text style={styles.primaryButtonText}>{inList ? 'Added' : 'Add'}</Text>
          </Pressable>
          <Pressable style={[styles.actionButton, styles.secondaryButton]} onPress={async () => {
            await savePriceAlert({ productId: item.product_id, productName: item.product_name, targetPrice: item.discounted_price, createdAt: new Date().toISOString() });
            Alert.alert('Price alert saved', `Tracking ${item.product_name}.`);
          }}>
            <Ionicons name="notifications-outline" size={15} color={colors.textPrimary} />
            <Text style={styles.secondaryButtonText}>Alert</Text>
          </Pressable>
          <Pressable style={[styles.actionButton, styles.tertiaryButton]} onPress={() => handleCardPress(item)}>
            <Ionicons name="git-compare-outline" size={15} color={colors.accentSecondary} />
            <Text style={styles.tertiaryButtonText}>Compare</Text>
          </Pressable>
        </View>
      </Pressable>
    );
  };

  if (!user) {
    return <View style={styles.centerState}><Ionicons name="person-outline" size={64} color={colors.textMuted} /><Text style={styles.stateTitle}>Sign in to see recommendations</Text><Text style={styles.stateText}>Get personalized deals based on your favourites, lists, and shopping activity.</Text></View>;
  }
  if (loading) {
    return <View style={styles.centerState}><ActivityIndicator size="large" color={colors.accentSecondary} /><Text style={styles.stateText}>Finding the best deals for you...</Text></View>;
  }
  if (error) {
    return <View style={styles.centerState}><Ionicons name="alert-circle-outline" size={64} color={colors.danger} /><Text style={styles.stateTitle}>Recommendation error</Text><Text style={styles.stateText}>{error}</Text><Pressable style={styles.retryButton} onPress={loadRecommendations}><Text style={styles.retryButtonText}>Try Again</Text></Pressable></View>;
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.heading}>For You</Text>
        <Text style={styles.subheading}>🔥 {filteredRecommendations.length} deals based on your shopping habits</Text>
      </View>

      <View style={styles.filterRow}>
        <Text style={styles.filterLabel}>Categories</Text>
        <Pressable style={styles.filterButton} onPress={() => setCategoryFilterVisible(true)}>
          <Ionicons name="options-outline" size={16} color={colors.accentSecondary} />
          <Text style={styles.filterButtonText}>Filter</Text>
        </Pressable>
      </View>

      <FlatList
        data={filteredRecommendations}
        keyExtractor={(item) => `${item.product_id}-${item.retailer_id}`}
        renderItem={renderRecommendation}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadRecommendations(); }} tintColor={colors.accentSecondary} />}
        ListEmptyComponent={<View style={styles.centerState}><Ionicons name="star-outline" size={56} color={colors.textMuted} /><Text style={styles.stateTitle}>No recommendations in this category</Text><Text style={styles.stateText}>Try another category or add items to favourites and My List.</Text></View>}
      />

      <Modal visible={listSelectionVisible} transparent animationType="fade" onRequestClose={() => setListSelectionVisible(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setListSelectionVisible(false)}>
          <View style={styles.bottomModal}>
            <Text style={styles.modalTitle}>Add to List</Text>
            <ScrollView style={styles.modalScroll}>
              {lists.map((list) => (
                <Pressable key={list.list_id} style={styles.modalItem} onPress={async () => {
                  if (!selectedRecommendation) return;
                  await addItemToList(list.list_id, {
                    product_id: selectedRecommendation.product_id,
                    name: selectedRecommendation.product_name,
                    category: selectedRecommendation.category,
                    deal: {
                      deal_id: 0,
                      product_id: selectedRecommendation.product_id,
                      retailer_id: selectedRecommendation.retailer_id,
                      supermarket_id: selectedRecommendation.supermarket_id ?? null,
                      deal_price: selectedRecommendation.discounted_price,
                      original_price: selectedRecommendation.original_price,
                      discount: selectedRecommendation.discount_percentage,
                      start_date: selectedRecommendation.valid_from,
                      end_date: selectedRecommendation.valid_to,
                      retailer_name: selectedRecommendation.retailer,
                      supermarket_name: selectedRecommendation.supermarket_name,
                    },
                  } as any);
                  setSelectedRecommendation(null);
                  setListSelectionVisible(false);
                }}>
                  <Text style={styles.modalItemText}>{list.list_name}</Text>
                  <Ionicons name="chevron-forward" size={20} color={colors.icon} />
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>

      <Modal visible={categoryFilterVisible} transparent animationType="fade" onRequestClose={() => setCategoryFilterVisible(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setCategoryFilterVisible(false)}>
          <Pressable style={styles.bottomModal} onPress={(e) => e.stopPropagation()}>
            <View style={styles.rowBetween}>
              <Text style={styles.modalTitle}>Filter Categories</Text>
              <Pressable onPress={() => setCategoryFilterVisible(false)}><Ionicons name="close" size={22} color={colors.textPrimary} /></Pressable>
            </View>
            <View style={styles.searchWrap}>
              <Ionicons name="search" size={18} color={colors.textSecondary} />
              <TextInput style={styles.searchInput} placeholder="Search categories" placeholderTextColor={colors.textMuted} value={categorySearchQuery} onChangeText={setCategorySearchQuery} />
            </View>
            <ScrollView style={styles.modalScroll}>
              {filteredCategoryOptions.map((category) => (
                <Pressable key={category} style={styles.modalItem} onPress={() => { setSelectedCategory(category); setCategoryFilterVisible(false); setCategorySearchQuery(''); }}>
                  <Text style={styles.modalItemText}>{category}</Text>
                  {selectedCategory === category ? <Ionicons name="checkmark-circle" size={20} color={colors.accentSecondary} /> : null}
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {selectedProductId ? (
        <ProductComparisonModal
          visible={comparisonModalVisible}
          productId={selectedProductId}
          initialProduct={selectedComparisonProduct}
          onClose={() => {
            setComparisonModalVisible(false);
            setSelectedProductId(null);
            setSelectedComparisonProduct(null);
          }}
          onAddToList={(deal) => {
            const retailerName = deal.retailers?.name || 'Unknown retailer';
            setSelectedRecommendation({
              product_id: Number(deal.product_id),
              product_name: deal.products?.name || deal.title || 'Unknown product',
              category: deal.products?.category || 'General',
              brand: deal.products?.brand || undefined,
              image_url: deal.products?.image_url || undefined,
              retailer: retailerName,
              original_price: Number(deal.original_price || deal.deal_price || 0),
              discounted_price: Number(deal.deal_price || 0),
              discount_percentage: Number(deal.discount || 0),
              retailer_id: Number(deal.retailer_id || 0),
              supermarket_id: null,
              supermarket_name: retailerName,
              reason: 'Based on your shopping activity',
              score: 0,
              valid_from: deal.start_date,
              valid_to: deal.end_date,
            });
            setListSelectionVisible(true);
          }}
          onToggleFavourite={(deal) => {
            const nextProductId = Number(deal.product_id);
            if (isFavourite(nextProductId)) {
              removeFromFavourites(nextProductId);
            } else {
              addToFavourites({
                product_id: nextProductId,
                name: deal.products?.name || deal.title || 'Unknown product',
                category: deal.products?.category,
                brand: deal.products?.brand,
                unit: deal.products?.unit,
                image_url: deal.products?.image_url,
                description: deal.products?.description,
              } as any);
            }
          }}
          isFavouriteDeal={(deal) => isFavourite(Number(deal.product_id))}
        />
      ) : null}
    </View>
  );
}

const createStyles = (colors: typeof Colors.light) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.screenBackground, paddingHorizontal: 16, paddingTop: 48 },
  header: { marginBottom: 16 },
  heading: { fontSize: 28, fontWeight: '700', color: colors.textPrimary, marginBottom: 4 },
  subheading: { fontSize: 14, color: colors.textSecondary },
  filterRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  filterLabel: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
  filterButton: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: `${colors.accentSecondary}18`, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999 },
  filterButtonText: { fontSize: 13, fontWeight: '600', color: colors.accentSecondary },
  listContent: { paddingBottom: 32 },
  centerState: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 28, backgroundColor: colors.screenBackground },
  stateTitle: { fontSize: 20, fontWeight: '700', color: colors.textPrimary, marginTop: 14, marginBottom: 8, textAlign: 'center' },
  stateText: { fontSize: 14, color: colors.textSecondary, textAlign: 'center', lineHeight: 20, marginTop: 12 },
  retryButton: { marginTop: 18, backgroundColor: colors.accentSecondary, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12 },
  retryButtonText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  card: { backgroundColor: colors.cardBackground, borderRadius: 20, borderWidth: 1, borderColor: colors.borderColor, padding: 14, marginBottom: 12, shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.06, shadowRadius: 14, elevation: 3 },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 10 },
  productImage: { width: 84, height: 84, borderRadius: 16, backgroundColor: colors.surface },
  productPlaceholder: { width: 84, height: 84, borderRadius: 16, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  productPlaceholderText: { fontSize: 28, fontWeight: '800', color: colors.textMuted },
  cardBody: { flex: 1 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  titleWrap: { flex: 1, marginRight: 12 },
  cardTitle: { fontSize: 18, fontWeight: '700', color: colors.textPrimary, lineHeight: 22 },
  iconButton: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  personalizedPill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, backgroundColor: `${colors.accentSecondary}16`, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, marginTop: 8, marginBottom: 6 },
  personalizedText: { fontSize: 12, fontWeight: '700', color: colors.accentSecondary },
  priceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6, marginTop: 2 },
  priceBlock: { flex: 1, marginRight: 12 },
  priceText: { fontSize: 30, fontWeight: '800', color: colors.textPrimary, lineHeight: 34 },
  oldPrice: { fontSize: 13, color: colors.textMuted, textDecorationLine: 'line-through', marginTop: 2 },
  discountBadge: { backgroundColor: '#ff3366', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4 },
  discountText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  valueStack: { gap: 3, marginBottom: 8 },
  savingsText: { fontSize: 13, fontWeight: '800', color: colors.accentSecondary },
  highlightText: { fontSize: 12, fontWeight: '800', color: '#b45309' },
  insightText: { fontSize: 13, lineHeight: 18, color: colors.textSecondary, marginBottom: 6 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginBottom: 10 },
  metaInline: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaInlineText: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  actionRow: { flexDirection: 'row', gap: 8 },
  actionButton: { flex: 1, minHeight: 42, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  primaryButton: { backgroundColor: colors.accentSecondary },
  secondaryButton: { backgroundColor: colors.surface },
  tertiaryButton: { backgroundColor: `${colors.accentSecondary}14` },
  primaryButtonText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  secondaryButtonText: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
  tertiaryButtonText: { color: colors.accentSecondary, fontSize: 13, fontWeight: '700' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  bottomModal: { backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, maxHeight: '75%' },
  modalTitle: { fontSize: 20, fontWeight: '700', color: colors.textPrimary, marginBottom: 14 },
  modalScroll: { maxHeight: 420 },
  modalItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: colors.cardBorder },
  modalItemText: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.surface, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 12 },
  searchInput: { flex: 1, fontSize: 15, color: colors.textPrimary },
});
