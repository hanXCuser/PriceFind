import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Pressable,
  Image,
  ActivityIndicator,
  Alert,
  LayoutChangeEvent,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/theme';
import { useTheme } from '@/contexts/ThemeContext';
import { ProductDealComparison, Product } from '@/utils/deals-grouping';
import { ComparableProductSeed, fetchComparableDealsForProduct } from '@/utils/deal-insights';
import { savePriceAlert } from '@/utils/alerts';

interface ProductComparisonModalProps {
  visible: boolean;
  productId: number;
  initialProduct?: ComparableProductSeed | null;
  comparisonPool?: ProductDealComparison[];
  onClose: () => void;
  onAddToList?: (deal: ProductDealComparison) => void;
  onToggleFavourite?: (deal: ProductDealComparison) => void;
  isFavouriteDeal?: (deal: ProductDealComparison) => boolean;
}

function normalizeComparisonName(value?: string | null) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractComparisonTokens(value?: string | null) {
  const stopWords = new Set([
    'and',
    'for',
    'the',
    'with',
    'from',
    'pack',
    'packs',
    'piece',
    'pieces',
    'item',
    'items',
    'product',
    'products',
    'fresh',
    'new',
    'large',
    'small',
    'medium',
    'kg',
    'g',
    'mg',
    'ml',
    'cl',
    'l',
    'lt',
    'x',
  ]);

  return normalizeComparisonName(value)
    .split(' ')
    .filter((token) => token.length > 2 && !stopWords.has(token) && !/^\d+$/.test(token));
}

function scoreComparisonName(targetName: string, candidateName: string) {
  if (!targetName || !candidateName) return 0;
  if (targetName === candidateName) return 100;
  if (targetName.includes(candidateName) || candidateName.includes(targetName)) return 80;

  const targetTokens = new Set(extractComparisonTokens(targetName));
  const candidateTokens = new Set(extractComparisonTokens(candidateName));
  if (targetTokens.size === 0 || candidateTokens.size === 0) return 0;

  let overlap = 0;
  targetTokens.forEach((token) => {
    if (candidateTokens.has(token)) overlap += 1;
  });

  return (overlap / Math.max(targetTokens.size, candidateTokens.size)) * 100;
}

function getProductRecord(products: ProductDealComparison['products']) {
  if (!products) return null;
  return Array.isArray(products) ? products[0] || null : products;
}

function getComparableDealsFromPool(
  pool: ProductDealComparison[],
  productId: number,
  seedProduct?: ComparableProductSeed | null
) {
  if (!pool.length) return [];

  const exactSeedDeal = pool.find((deal) => Number(deal.product_id) === Number(productId));
  const resolvedProduct = seedProduct || getProductRecord(exactSeedDeal?.products);
  const targetName = normalizeComparisonName(resolvedProduct?.name || exactSeedDeal?.title);
  const targetBrand = normalizeComparisonName(resolvedProduct?.brand);
  const targetCategory = normalizeComparisonName(resolvedProduct?.category);
  const targetTokens = extractComparisonTokens(resolvedProduct?.name || exactSeedDeal?.title);

  if (!targetName && !targetCategory) {
    return exactSeedDeal ? [exactSeedDeal] : [];
  }

  const filtered = pool.filter((deal) => {
    const product = getProductRecord(deal.products);
    const candidateName = normalizeComparisonName(product?.name || deal.title);
    const candidateBrand = normalizeComparisonName(product?.brand);
    const candidateCategory = normalizeComparisonName(product?.category);
    const candidateTokens = extractComparisonTokens(product?.name || deal.title);
    const sharedTokenCount = targetTokens.filter((token) => candidateTokens.includes(token)).length;

    if (!candidateName && !candidateCategory) return false;
    if (Number(deal.product_id) === Number(productId)) return true;

    const nameScore = scoreComparisonName(targetName, candidateName);
    const sameBrand = Boolean(targetBrand && candidateBrand && targetBrand === candidateBrand);
    const sameCategory = Boolean(targetCategory && candidateCategory && targetCategory === candidateCategory);
    const singleKeywordMatch =
      targetTokens.length === 1 &&
      candidateTokens.includes(targetTokens[0]) &&
      (sameCategory || sameBrand || nameScore >= 35);

    return (
      nameScore >= 55 ||
      (sameBrand && (nameScore >= 35 || sharedTokenCount >= 1)) ||
      (sameCategory && (sharedTokenCount >= 1 || nameScore >= 35)) ||
      sharedTokenCount >= 2 ||
      (targetTokens.length > 0 && sharedTokenCount === targetTokens.length) ||
      singleKeywordMatch
    );
  });

  const uniqueByDeal = new Map<number, ProductDealComparison>();
  filtered.forEach((deal) => {
    uniqueByDeal.set(Number(deal.deal_id), deal);
  });

  return Array.from(uniqueByDeal.values()).sort((a, b) => {
    const aIsTarget = Number(a.product_id) === Number(productId) ? 1 : 0;
    const bIsTarget = Number(b.product_id) === Number(productId) ? 1 : 0;
    if (aIsTarget !== bIsTarget) {
      return bIsTarget - aIsTarget;
    }

    return Number(a.deal_price || 0) - Number(b.deal_price || 0);
  });
}

export default function ProductComparisonModal({
  visible,
  productId,
  initialProduct,
  comparisonPool,
  onClose,
  onAddToList,
  onToggleFavourite,
  isFavouriteDeal,
}: ProductComparisonModalProps) {
  const { colorScheme } = useTheme();
  const colors = Colors[colorScheme];
  const styles = useMemo(() => createStyles(colors, colorScheme), [colors, colorScheme]);

  const [loading, setLoading] = useState(true);
  const [deals, setDeals] = useState<ProductDealComparison[]>([]);
  const [product, setProduct] = useState<Product | null>(null);
  const [retailerSectionY, setRetailerSectionY] = useState(0);
  const scrollViewRef = useRef<ScrollView>(null);
  const [activeProductId, setActiveProductId] = useState(productId);
  const [activeInitialProduct, setActiveInitialProduct] = useState<ComparableProductSeed | null>(initialProduct || null);

  useEffect(() => {
    if (!visible) return;
    setActiveProductId(productId);
    setActiveInitialProduct(initialProduct || null);
  }, [visible, productId, initialProduct]);

  useEffect(() => {
    if (visible && activeProductId) {
      loadProductDeals();
    }
  }, [visible, activeProductId, activeInitialProduct, comparisonPool]);

  const loadProductDeals = async () => {
    setLoading(true);
    try {
      if (activeInitialProduct?.name) {
        setProduct((current) => current || (activeInitialProduct as Product));
      }

      const localMatches = comparisonPool
        ? getComparableDealsFromPool(comparisonPool, activeProductId, activeInitialProduct)
        : [];

      if (localMatches.length > 0) {
        setDeals(localMatches);
        const firstProduct = getProductRecord(localMatches[0].products);
        if (firstProduct) {
          setProduct(firstProduct as Product);
        } else if (activeInitialProduct?.name) {
          setProduct(activeInitialProduct as Product);
        }
        scrollViewRef.current?.scrollTo({ y: 0, animated: false });
        return;
      }

      const data = (await fetchComparableDealsForProduct(
        activeProductId,
        activeInitialProduct
      )) as unknown as ProductDealComparison[];
      setDeals(data);
      if (data.length > 0 && data[0].products) {
        setProduct((data[0].products as Product) || (activeInitialProduct as Product) || null);
      } else if (activeInitialProduct?.name) {
        setProduct(activeInitialProduct as Product);
      }
      scrollViewRef.current?.scrollTo({ y: 0, animated: false });
    } catch (error) {
      console.error('Error loading product deals:', error);
    } finally {
      setLoading(false);
    }
  };

  const formatPrice = (price?: number | null) => {
    if (typeof price !== 'number' || !Number.isFinite(price)) {
      return 'Price unavailable';
    }

    return `Rs ${price.toFixed(0)}`;
  };
  const formatDiscount = (discount?: number) => (discount ? `${discount.toFixed(0)}%` : null);
  const formatDate = (dateString: string) =>
    new Date(dateString).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const averagePrice = useMemo(() => {
    if (!deals.length) return null;
    const numericPrices = deals
      .map((deal) => Number(deal.deal_price))
      .filter((price) => Number.isFinite(price) && price > 0);

    if (!numericPrices.length) return null;

    return numericPrices.reduce((sum, price) => sum + price, 0) / numericPrices.length;
  }, [deals]);
  const highestPrice = useMemo(() => {
    if (!deals.length) return null;
    const numericPrices = deals
      .map((deal) => Number(deal.deal_price))
      .filter((price) => Number.isFinite(price) && price > 0);

    if (!numericPrices.length) return null;

    return Math.max(...numericPrices);
  }, [deals]);
  const alternatives = useMemo(
    () =>
      deals
        .filter((deal) => Number(deal.product_id) !== Number(activeProductId))
        .slice(0, 3),
    [deals, activeProductId]
  );
  const bestDeal = deals[0];
  const retailerSavings =
    highestPrice !== null && deals.length > 1 ? Math.max(highestPrice - deals[0].deal_price, 0) : null;
  const originalPriceSavings =
    bestDeal?.original_price && bestDeal.original_price > bestDeal.deal_price
      ? bestDeal.original_price - bestDeal.deal_price
      : null;
  const bestSavings =
    retailerSavings && retailerSavings > 0
      ? retailerSavings
      : originalPriceSavings && originalPriceSavings > 0
        ? originalPriceSavings
        : null;

  const getDealQuality = (deal: ProductDealComparison) => {
    const discount = deal.discount || 0;
    if (discount >= 20) return { label: 'Excellent deal', color: '#0f766e' };
    if (discount >= 10) return { label: 'Good deal', color: '#1d4ed8' };
    return { label: 'Fair price', color: '#6b7280' };
  };

  const getRetailerBadgeColor = (retailerName: string): string => {
    const name = retailerName.toLowerCase();
    if (name.includes('intermarkt') || name.includes('intermart')) return '#10b981';
    if (name.includes('winners')) return '#ef4444';
    if (name.includes('super u') || name.includes('spar')) return '#22c55e';
    return '#0f766e';
  };

  const getRetailerBadgeInitial = (retailerName: string): string => {
    const name = retailerName.toLowerCase();
    if (name.includes('intermarkt') || name.includes('intermart')) return 'I';
    if (name.includes('winners')) return 'W';
    if (name.includes('super u')) return 'U';
    if (name.includes('spar')) return 'S';
    return retailerName.charAt(0).toUpperCase();
  };

  const cheapestPrice = deals.length > 0 ? Number(deals[0].deal_price || 0) : 0;
  const handleRetailerSectionLayout = (event: LayoutChangeEvent) => {
    setRetailerSectionY(event.nativeEvent.layout.y);
  };
  const openComparedProduct = (deal: ProductDealComparison) => {
    const nextProductId = Number(deal.product_id);
    if (!Number.isFinite(nextProductId) || nextProductId <= 0) return;

    setProduct({
      product_id: nextProductId,
      name: deal.products?.name || deal.title || product?.name || 'Unknown product',
      brand: deal.products?.brand,
      category: deal.products?.category,
      unit: deal.products?.unit,
      image_url: deal.products?.image_url,
      description: deal.products?.description,
    });
    setActiveProductId(nextProductId);
    setActiveInitialProduct({
      product_id: nextProductId,
      name: deal.products?.name || deal.title || product?.name,
      brand: deal.products?.brand,
      category: deal.products?.category,
      unit: deal.products?.unit,
      image_url: deal.products?.image_url,
      description: deal.products?.description,
    });
  };
  const targetProductName = useMemo(() => normalizeComparisonName(product?.name), [product?.name]);
  const getMatchType = (deal: ProductDealComparison) => {
    const candidateName = normalizeComparisonName(deal.products?.name || deal.title);
    if (
      Number(deal.product_id) === Number(activeProductId) ||
      (targetProductName && candidateName === targetProductName)
    ) {
      return {
        label: 'Same product',
        tone: 'exact' as const,
      };
    }

    return {
      label: 'Similar alternative',
      tone: 'similar' as const,
    };
  };
  const cheapestDeals = useMemo(() => {
    if (!deals.length) return [] as ProductDealComparison[];
    const minPrice = deals[0].deal_price;
    return deals.filter((deal) => Math.abs(deal.deal_price - minPrice) < 0.0001);
  }, [deals]);

  const cheapestStoreNames = useMemo(
    () => Array.from(new Set(cheapestDeals.map((deal) => deal.retailers?.name || 'Unknown retailer'))),
    [cheapestDeals]
  );

  const isCheapestTie = cheapestStoreNames.length > 1;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.topGlow} />
        <View style={styles.secondaryGlow} />
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} style={styles.closeButton}>
            <Ionicons name="close" size={28} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Price Comparison</Text>
          <View style={styles.headerSpacer} />
        </View>

        {loading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={colors.accentSecondary} />
          </View>
        ) : (
          <ScrollView
            style={styles.content}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.contentPadding}
            ref={(ref) => {
              scrollViewRef.current = ref;
            }}
          >
            {product && (
              <View style={styles.heroCard}>
                <View style={styles.productSection}>
                  {product.image_url ? (
                    <Image source={{ uri: product.image_url }} style={styles.productImage} resizeMode="contain" />
                  ) : null}
                  <View style={styles.productInfo}>
                    {product.category && <Text style={styles.categoryBadge}>{product.category.toUpperCase()}</Text>}
                    <Text style={styles.productName}>{product.name}</Text>
                    
                    {product.description ? (
                      <Text style={styles.productDescription} numberOfLines={3}>{product.description}</Text>
                    ) : null}
                    {product.unit ? <Text style={styles.productUnit}>{product.unit}</Text> : null}
                  </View>
                </View>
                {bestDeal ? (
                  <View style={styles.heroInsightRow}>
                    <View style={styles.heroInsightCard}>
                      <Text style={styles.heroInsightLabel}>Cheapest retailer</Text>
                      <Text style={styles.heroInsightValue}>{bestDeal.retailers?.name || 'Unknown'}</Text>
                    </View>
                    <View style={styles.heroInsightCard}>
                      <Text style={styles.heroInsightLabel}>You save</Text>
                      <Text style={styles.heroInsightValue}>
                        {bestSavings !== null ? `Rs ${Math.round(bestSavings)}` : 'Best available'}
                      </Text>
                    </View>
                  </View>
                ) : null}
                {bestDeal ? (
                  <View style={styles.ctaRow}>
                    {onAddToList ? (
                      <TouchableOpacity style={styles.primaryCta} onPress={() => onAddToList(bestDeal)}>
                        <Ionicons name="add-circle-outline" size={18} color="#fff" />
                        <Text style={styles.primaryCtaText}>Add to list</Text>
                      </TouchableOpacity>
                    ) : null}
                    {onToggleFavourite ? (
                      <TouchableOpacity
                        style={styles.secondaryCta}
                        onPress={() => scrollViewRef.current?.scrollTo({ y: Math.max(retailerSectionY - 16, 0), animated: true })}
                      >
                        <Ionicons name="git-compare-outline" size={18} color={colors.textPrimary} />
                        <Text style={styles.secondaryCtaText}>Compare</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}
              </View>
            )}

            {deals.length > 0 ? (
              <View style={styles.bestPriceSection}>
                <View style={styles.bestPriceHeader}>
                  <Ionicons name="checkmark-circle" size={20} color={colors.accentSecondary} />
                  <Text style={styles.bestPriceLabel}>{isCheapestTie ? 'BEST PRICE (TIE)' : 'BEST PRICE'}</Text>
                </View>
                <View style={styles.bestPriceCard}>
                  <View style={styles.priceRow}>
                    <Text style={styles.bestPrice}>{formatPrice(cheapestPrice)}</Text>
                    <View style={[styles.storeBadge, { backgroundColor: getRetailerBadgeColor(deals[0].retailers?.name || '') }]}>
                      <Text style={styles.storeBadgeText}>{getRetailerBadgeInitial(deals[0].retailers?.name || '')}</Text>
                    </View>
                  </View>
                  <Text style={styles.storeName}>
                    {isCheapestTie ? `Same cheapest at ${cheapestStoreNames.join(', ')}` : deals[0].retailers?.name || 'Unknown retailer'}
                  </Text>
                  <Text style={styles.bestPriceMeta}>
                    {retailerSavings && retailerSavings > 0
                      ? `Save Rs ${Math.round(retailerSavings)} versus the highest listed retailer`
                      : originalPriceSavings && originalPriceSavings > 0
                        ? `Save Rs ${Math.round(originalPriceSavings)} versus the regular price`
                        : 'Best available match right now'}
                  </Text>
                  <View style={styles.metricRow}>
                    <View style={styles.metricPill}>
                      <Ionicons name="time-outline" size={14} color={colors.textSecondary} />
                      <Text style={styles.metricPillText}>Until {formatDate(deals[0].end_date)}</Text>
                    </View>
                    {averagePrice !== null && Number.isFinite(averagePrice) ? (
                      <View style={styles.metricPill}>
                        <Ionicons name="stats-chart-outline" size={14} color={colors.textSecondary} />
                        <Text style={styles.metricPillText}>Avg {formatPrice(averagePrice)}</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              </View>
            ) : null}

            {deals.length > 0 ? (
              <View style={styles.storesSection} onLayout={handleRetailerSectionLayout}>
                <View style={styles.storesSectionHeader}>
                  <Ionicons name="storefront-outline" size={20} color={colors.textSecondary} />
                  <Text style={styles.storesSectionTitle}>Retailer Prices</Text>
                </View>

                {deals.map((deal) => {
                  const matchType = getMatchType(deal);
                  const isDealFavourite = isFavouriteDeal ? isFavouriteDeal(deal) : false;
                  return (
                  <TouchableOpacity
                    key={deal.deal_id}
                    style={styles.storeCard}
                    activeOpacity={0.92}
                    onPress={() => openComparedProduct(deal)}
                  >
                    <View style={styles.storeCardLeft}>
                      <View style={[styles.storeIcon, { backgroundColor: getRetailerBadgeColor(deal.retailers?.name || '') }]}>
                        <Text style={styles.storeIconText}>{getRetailerBadgeInitial(deal.retailers?.name || '')}</Text>
                      </View>
                      <View style={styles.storeInfo}>
                        <Text style={styles.storeCardName}>{deal.retailers?.name || 'Unknown retailer'}</Text>
                        <Text style={styles.comparisonName} numberOfLines={2}>{deal.products?.name || deal.title}</Text>
                        <View
                          style={[
                            styles.matchPill,
                            styles.storeMatchPill,
                            matchType.tone === 'exact' ? styles.matchPillExact : styles.matchPillSimilar,
                          ]}
                        >
                          <Text
                            style={[
                              styles.matchPillText,
                              matchType.tone === 'exact' ? styles.matchPillTextExact : styles.matchPillTextSimilar,
                            ]}
                          >
                            {matchType.label}
                          </Text>
                        </View>
                        <Text style={styles.updatedText}>Valid until {formatDate(deal.end_date)}</Text>
                        <Text style={[styles.qualityText, { color: getDealQuality(deal).color }]}>
                          {getDealQuality(deal).label}
                        </Text>
                      </View>
                    </View>
                    <View style={styles.storeCardRight}>
                      <Text style={styles.storePrice}>{formatPrice(deal.deal_price)}</Text>
                      {cheapestDeals.some((best) => best.deal_id === deal.deal_id) ? (
                        <View style={styles.cheapestBadge}>
                          <Text style={styles.cheapestText}>CHEAPEST</Text>
                        </View>
                      ) : null}
                      {deal.discount && deal.discount > 0 ? <Text style={styles.discountText}>{formatDiscount(deal.discount)} off</Text> : null}
                      {highestPrice && deals.length > 1 && highestPrice - deal.deal_price > 0 ? (
                        <Text style={styles.inlineSavingText}>
                          Save Rs {Math.round(highestPrice - deal.deal_price)}
                        </Text>
                      ) : null}
                      <View style={styles.cardActions}>
                        {onToggleFavourite ? (
                          <Pressable
                            style={styles.inlineAction}
                            onPress={(event) => {
                              event.stopPropagation();
                              onToggleFavourite(deal);
                            }}
                          >
                            <Ionicons
                              name={isDealFavourite ? 'heart' : 'heart-outline'}
                              size={16}
                              color={isDealFavourite ? '#ff3366' : colors.textPrimary}
                            />
                          </Pressable>
                        ) : null}
                        {onAddToList ? (
                          <Pressable
                            style={styles.inlineAction}
                            onPress={(event) => {
                              event.stopPropagation();
                              onAddToList(deal);
                            }}
                          >
                            <Ionicons name="add-circle-outline" size={16} color={colors.accentSecondary} />
                          </Pressable>
                        ) : null}
                      </View>
                    </View>
                  </TouchableOpacity>
                )})}
              </View>
            ) : null}

            {alternatives.length > 0 ? (
              <View style={styles.alternativeSection}>
                <View style={styles.storesSectionHeader}>
                  <Ionicons name="cash-outline" size={20} color={colors.textSecondary} />
                  <Text style={styles.storesSectionTitle}>Alternative Cheaper Products</Text>
                </View>
                {alternatives.map((deal) => (
                  <TouchableOpacity
                    key={`alt-${deal.deal_id}`}
                    style={styles.alternativeCard}
                    activeOpacity={0.92}
                    onPress={() => openComparedProduct(deal)}
                  >
                    <View style={styles.alternativeInfo}>
                      <Text style={styles.alternativeName} numberOfLines={2}>
                        {deal.products?.name || deal.title}
                      </Text>
                      <Text style={styles.alternativeMeta}>{deal.retailers?.name || 'Unknown retailer'}</Text>
                      <View style={[styles.matchPill, styles.matchPillSimilar, styles.alternativeMatchPill]}>
                        <Text style={[styles.matchPillText, styles.matchPillTextSimilar]}>Similar alternative</Text>
                      </View>
                    </View>
                    <View style={styles.alternativeRight}>
                      <Text style={styles.alternativePrice}>{formatPrice(deal.deal_price)}</Text>
                      {onAddToList ? (
                        <Pressable
                          style={styles.altAction}
                          onPress={(event) => {
                            event.stopPropagation();
                            onAddToList(deal);
                          }}
                        >
                          <Ionicons name="add-circle-outline" size={16} color={colors.accentSecondary} />
                          <Text style={styles.altActionText}>Add</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}

            {deals.length > 0 && product ? (
              <TouchableOpacity
                style={styles.alertButton}
                onPress={async () => {
                  await savePriceAlert({
                    productId,
                    productName: product.name,
                    targetPrice: deals[0]?.deal_price,
                    createdAt: new Date().toISOString(),
                  });
                  Alert.alert('Price alert saved', `We'll keep tracking ${product.name}.`);
                }}
              >
                <Ionicons name="notifications-outline" size={20} color="#fff" />
                <Text style={styles.alertButtonText}>Track Price</Text>
              </TouchableOpacity>
            ) : null}

            {deals.length === 0 && !loading ? (
              <View style={styles.emptyState}>
                <Ionicons name="alert-circle-outline" size={64} color={colors.textSecondary} />
                <Text style={styles.emptyText}>No comparable deals found for this product</Text>
              </View>
            ) : null}
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

const createStyles = (colors: typeof Colors.light, colorScheme: 'light' | 'dark') =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.screenBackground,
    },
    topGlow: {
      position: 'absolute',
      top: -90,
      left: -40,
      width: 240,
      height: 240,
      borderRadius: 120,
      backgroundColor: colorScheme === 'dark' ? 'rgba(20, 184, 166, 0.14)' : 'rgba(13, 148, 136, 0.18)',
    },
    secondaryGlow: {
      position: 'absolute',
      top: 120,
      right: -70,
      width: 220,
      height: 220,
      borderRadius: 110,
      backgroundColor: colorScheme === 'dark' ? 'rgba(245, 158, 11, 0.08)' : 'rgba(245, 158, 11, 0.10)',
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingTop: 60,
      paddingBottom: 16,
      borderBottomWidth: 1,
      borderBottomColor: colors.cardBorder,
    },
    closeButton: { padding: 4 },
    headerTitle: {
      fontSize: 18,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    headerSpacer: { width: 28 },
    loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    content: { flex: 1 },
    contentPadding: { paddingBottom: 30 },
    heroCard: {
      backgroundColor: colors.card,
      borderRadius: 28,
      paddingHorizontal: 18,
      paddingVertical: 18,
      marginHorizontal: 16,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    productSection: { alignItems: 'center' },
    productImage: { width: 190, height: 190, marginBottom: 14, borderRadius: 18 },
    productInfo: { alignItems: 'center' },
    categoryBadge: {
      fontSize: 12,
      fontWeight: '800',
      letterSpacing: 0.7,
      marginBottom: 8,
      color: colors.accentSecondary,
    },
    productName: {
      fontSize: 26,
      fontWeight: '800',
      textAlign: 'center',
      marginBottom: 6,
      color: colors.textPrimary,
    },
    
    productDescription: {
      fontSize: 14,
      lineHeight: 20,
      color: colors.textSecondary,
      textAlign: 'center',
      marginBottom: 8,
    },
    productUnit: {
      fontSize: 16,
      color: colors.textPrimary,
      textAlign: 'center',
    },
    heroInsightRow: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 18,
    },
    heroInsightCard: {
      flex: 1,
      backgroundColor: colorScheme === 'dark' ? colors.surface : '#f6faf9',
      borderRadius: 16,
      padding: 12,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    heroInsightLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textMuted,
      marginBottom: 4,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    heroInsightValue: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    ctaRow: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 14,
    },
    primaryCta: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: colors.accentSecondary,
      borderRadius: 16,
      paddingVertical: 13,
    },
    primaryCtaText: {
      fontSize: 14,
      fontWeight: '800',
      color: '#fff',
    },
    secondaryCta: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: colors.card,
      borderRadius: 16,
      paddingVertical: 13,
      paddingHorizontal: 16,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    secondaryCtaText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    bestPriceSection: { paddingHorizontal: 16, marginBottom: 20 },
    bestPriceHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
    bestPriceLabel: {
      fontSize: 12,
      fontWeight: '800',
      color: colors.accentSecondary,
      marginLeft: 6,
      letterSpacing: 0.5,
    },
    bestPriceCard: {
      backgroundColor: colorScheme === 'dark' ? colors.card : '#e7f6f1',
      borderRadius: 22,
      padding: 18,
      borderWidth: 1,
      borderColor: colorScheme === 'dark' ? colors.cardBorder : '#cfe9e0',
    },
    priceRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 8,
    },
    bestPrice: { fontSize: 34, fontWeight: '800', color: colors.accentSecondary },
    storeBadge: {
      width: 42,
      height: 42,
      borderRadius: 21,
      justifyContent: 'center',
      alignItems: 'center',
    },
    storeBadgeText: { color: '#fff', fontSize: 18, fontWeight: '800' },
    storeName: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    bestPriceMeta: {
      fontSize: 13,
      color: colors.textSecondary,
      marginTop: 4,
      marginBottom: 10,
    },
    metricRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    metricPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colorScheme === 'dark' ? colors.surface : '#f3faf7',
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    metricPillText: {
      fontSize: 12,
      color: colors.textSecondary,
      fontWeight: '600',
    },
    matchPill: {
      alignSelf: 'flex-start',
      borderRadius: 999,
      paddingHorizontal: 9,
      paddingVertical: 4,
      marginBottom: 6,
    },
    matchPillExact: {
      backgroundColor: colorScheme === 'dark' ? 'rgba(13, 148, 136, 0.18)' : '#e8f7f3',
    },
    matchPillSimilar: {
      backgroundColor: colorScheme === 'dark' ? 'rgba(245, 158, 11, 0.18)' : '#fff4df',
    },
    matchPillText: {
      fontSize: 11,
      fontWeight: '700',
    },
    matchPillTextExact: {
      color: colors.accentSecondary,
    },
    matchPillTextSimilar: {
      color: '#b45309',
    },
    storesSection: { paddingHorizontal: 16, marginBottom: 18 },
    storesSectionHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
    storesSectionTitle: {
      fontSize: 17,
      fontWeight: '800',
      marginLeft: 8,
      color: colors.textPrimary,
    },
    storeCard: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      padding: 16,
      borderRadius: 22,
      borderWidth: 1,
      marginBottom: 12,
      backgroundColor: colors.card,
      borderColor: colors.cardBorder,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: colorScheme === 'dark' ? 0 : 0.05,
      shadowRadius: 14,
      elevation: 2,
    },
    storeCardLeft: { flexDirection: 'row', alignItems: 'center', flex: 1 },
    storeIcon: {
      width: 44,
      height: 44,
      borderRadius: 22,
      justifyContent: 'center',
      alignItems: 'center',
      marginRight: 12,
    },
    storeIconText: { color: '#fff', fontSize: 18, fontWeight: '800' },
    storeInfo: { flex: 1 },
    storeCardName: {
      fontSize: 18,
      fontWeight: '700',
      marginBottom: 4,
      color: colors.textPrimary,
    },
    comparisonName: {
      fontSize: 14,
      marginBottom: 4,
      color: colors.textPrimary,
    },
    storeMatchPill: {
      marginBottom: 6,
    },
    updatedText: {
      fontSize: 13,
      color: colors.textSecondary,
    },
    qualityText: {
      fontSize: 12,
      fontWeight: '700',
      marginTop: 4,
    },
    storeCardRight: { alignItems: 'flex-end', marginLeft: 12 },
    storePrice: {
      fontSize: 21,
      fontWeight: '800',
      marginBottom: 4,
      color: colors.textPrimary,
    },
    cheapestBadge: {
      backgroundColor: colors.accentSecondary,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 999,
      marginBottom: 4,
    },
    cheapestText: { color: '#fff', fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
    discountText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.accentSecondary,
    },
    inlineSavingText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textSecondary,
      marginTop: 3,
    },
    cardActions: { flexDirection: 'row', gap: 8, marginTop: 8 },
    inlineAction: {
      width: 34,
      height: 34,
      borderRadius: 17,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.card,
    },
    alertButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      marginHorizontal: 16,
      marginBottom: 18,
      paddingVertical: 16,
      borderRadius: 18,
      backgroundColor: colors.textPrimary,
    },
    alertButtonText: { fontSize: 16, fontWeight: '800', marginLeft: 8, color: '#fff' },
    alternativeSection: {
      paddingHorizontal: 16,
      marginBottom: 18,
    },
    alternativeCard: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: colors.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 14,
      marginBottom: 10,
    },
    alternativeInfo: {
      flex: 1,
      marginRight: 12,
    },
    alternativeName: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textPrimary,
      marginBottom: 4,
    },
    alternativeMeta: {
      fontSize: 12,
      color: colors.textSecondary,
      marginBottom: 6,
    },
    alternativeMatchPill: {
      marginBottom: 0,
    },
    alternativeRight: {
      alignItems: 'flex-end',
      gap: 6,
    },
    alternativePrice: {
      fontSize: 18,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    altAction: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    altActionText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.accentSecondary,
    },
    emptyState: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingVertical: 60,
      paddingHorizontal: 32,
    },
    emptyText: {
      fontSize: 16,
      marginTop: 16,
      textAlign: 'center',
      color: colors.textSecondary,
    },
  });



