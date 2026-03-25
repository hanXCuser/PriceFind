import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useMemo, useState } from 'react';
import * as Location from 'expo-location';
import {
  ActivityIndicator,
  Alert,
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
import { useList } from '@/contexts/ListContext';
import { useFavourites } from '@/contexts/FavouritesContext';
import { useTheme } from '@/contexts/ThemeContext';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { 
  fetchActiveDeals,
  fetchDealsByRetailer, 
  fetchDealsByDateRange,
  fetchCategories,
  CheapestProduct, 
  RetailerDeals,
  DealWithProduct
} from '@/utils/deals-grouping';
import DealCard from '@/components/DealCard';
import ProductComparisonModal from '@/components/ProductComparisonModal';
import { Colors } from '@/constants/theme';
import { fetchRetailerDistanceMap } from '@/utils/deal-insights';
import { getUserPreferences, UserPreferences } from '@/utils/preferences';

export default function HomeScreen() {
  const [activeDeals, setActiveDeals] = useState<DealWithProduct[]>([]);
  const [retailerDeals, setRetailerDeals] = useState<RetailerDeals[]>([]);
  const [categories, setCategories] = useState<string[]>(['All']);
  const [userLocation, setUserLocation] = useState<string>('Port Louis, MU');
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchInputValue, setSearchInputValue] = useState('');
  const [categoryFilterVisible, setCategoryFilterVisible] = useState(false);
  const [categorySearchQuery, setCategorySearchQuery] = useState('');
  const [userCoordinates, setUserCoordinates] = useState<{ latitude: number; longitude: number } | null>(null);
  const [retailerDistances, setRetailerDistances] = useState<Map<number, number>>(new Map());
  const [preferences, setPreferences] = useState<UserPreferences>({ preferredStores: [], maxDistanceKm: 8, favouriteCategories: [] });
  const [modalVisible, setModalVisible] = useState(false);
  const [selectedRetailer, setSelectedRetailer] = useState<RetailerDeals | null>(null);
  const [retailerDealsData, setRetailerDealsData] = useState<DealWithProduct[]>([]);
  const [loadingRetailerDeals, setLoadingRetailerDeals] = useState(false);
  const [allDealsVisible, setAllDealsVisible] = useState(false);
  const [dealFilter, setDealFilter] = useState<'Active' | 'Previous'>('Active');
  const [listSelectionVisible, setListSelectionVisible] = useState(false);
  const [selectedProductToAdd, setSelectedProductToAdd] = useState<any>(null);
  const [newListName, setNewListName] = useState('');
  const [isCreatingList, setIsCreatingList] = useState(false);
  const [comparisonModalVisible, setComparisonModalVisible] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState<number | null>(null);
  const [selectedComparisonProduct, setSelectedComparisonProduct] = useState<CheapestProduct | null>(null);
  const [imageLoadFailures, setImageLoadFailures] = useState<Set<number>>(new Set());
  const selectedCategoryLabel = selectedCategory.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  
  const { lists, addItemToList, removeFromList, isInList, createList } = useList();
  const { addToFavourites, removeFromFavourites, isFavourite } = useFavourites();
  const { user } = useAuth();
  const { colorScheme } = useTheme();
  const colors = Colors[colorScheme];
  const styles = useMemo(() => createStyles(colors, colorScheme), [colors, colorScheme]);

  const fetchDeals = useCallback(async () => {
    setIsLoading(true);

    try {
      const [active, retailers] = await Promise.all([
        fetchActiveDeals(undefined, selectedCategory, searchQuery),
        fetchDealsByRetailer()
      ]);
      
      setActiveDeals(active);
      setRetailerDeals(retailers);
      console.log(`Loaded ${active.length} active deals and ${retailers.length} retailer deals`);
    } catch (err) {
      console.error('Error fetching data:', err);
    } finally {
      setIsLoading(false);
    }
  }, [selectedCategory, searchQuery]);

  useEffect(() => {
    fetchDeals();
  }, [fetchDeals]);

  useEffect(() => {
    // Reset failed-image cache whenever product list refreshes.
    setImageLoadFailures(new Set());
  }, [activeDeals]);

  useEffect(() => {
    const loadCategories = async () => {
      const cats = await fetchCategories();
      // Guardrail in UI as well: remove hidden chars/duplicates from any API noise.
      const normalized = Array.from(
        new Map(
          cats
            .map((item) =>
              String(item ?? '')
                .replace(/[\u200B-\u200D\uFEFF]/g, '')
                .replace(/\s+/g, ' ')
                .trim()
            )
            .filter(Boolean)
            .map((item) => [item.toLowerCase(), item] as const)
        ).values()
      );
      setCategories(normalized);
    };
    loadCategories();
  }, []);

  useEffect(() => {
    const loadPersonalization = async () => {
      const nextPreferences = await getUserPreferences();
      setPreferences(nextPreferences);

      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (permission.status !== 'granted') {
          return;
        }

        const position =
          (await Location.getLastKnownPositionAsync()) ||
          (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));

        const nextCoords = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };

        setUserCoordinates(nextCoords);
        setRetailerDistances(await fetchRetailerDistanceMap(nextCoords));
      } catch (error) {
        console.log('Home personalization location unavailable:', error);
      }
    };

    loadPersonalization();
  }, []);
  useEffect(() => {
    const loadUserLocation = async () => {
      if (user?.id) {
        // Try getting location from user_metadata first
        const metadataAddress = user.user_metadata?.address;
        if (metadataAddress && !metadataAddress.includes('@')) {
          setUserLocation(metadataAddress);
          return;
        }

        // Fall back to database
        const { data } = await supabase
          .from('users')
          .select('location')
          .eq('auth_user_id', user.id)
          .maybeSingle();

        if (data?.location && !data.location.includes('@')) {
          setUserLocation(data.location);
        }
      }
    };
    loadUserLocation();
  }, [user]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchDeals();
    setRefreshing(false);
  }, [fetchDeals]);

  const handleSearchSubmit = useCallback(() => {
    setSearchQuery(searchInputValue.trim());
  }, [searchInputValue]);

  const handleRetailerDealPress = async (retailer: RetailerDeals) => {
    setSelectedRetailer(retailer);
    setLoadingRetailerDeals(true);
    setModalVisible(true);

    try {
      const deals = await fetchDealsByDateRange(retailer.start_date, retailer.end_date);
      const filteredDeals = deals.filter(d => d.retailer_id === retailer.retailer_id);
      setRetailerDealsData(filteredDeals);
    } catch (err) {
      console.error('Error fetching retailer deals:', err);
    } finally {
      setLoadingRetailerDeals(false);
    }
  };

  const handleProductPress = (product: CheapestProduct) => {
    console.log('Product pressed:', product.name);
    setSelectedComparisonProduct(product);
    setSelectedProductId(product.product_id);
    setComparisonModalVisible(true);
  };

  const handleDealPress = (deal: DealWithProduct) => {
    console.log('Deal pressed:', deal.products?.name || deal.title);
  };

  const handleAddToList = (item: any) => {
    setSelectedProductToAdd(item);
    setNewListName('');
    setListSelectionVisible(true);
  };

  const handleSelectList = async (listId: number) => {
    const productId =
      selectedProductToAdd?.product_id ??
      selectedProductToAdd?.deal?.product_id ??
      selectedProductToAdd?.deal?.products?.product_id;

    if (!productId) {
      console.warn('Cannot add to list: missing product_id');
      setListSelectionVisible(false);
      setSelectedProductToAdd(null);
      return;
    }

    const { data: existingItem, error: existingItemError } = await supabase
      .from('list_items')
      .select('item_id')
      .eq('list_id', listId)
      .eq('product_id', productId)
      .maybeSingle();

    if (existingItemError) {
      console.error('Error checking existing list item:', existingItemError);
      Alert.alert('Unable to add product', 'Please try again in a moment.');
      return;
    }

    if (existingItem) {
      Alert.alert('Already added', 'This product is already in the selected list.');
      setListSelectionVisible(false);
      setSelectedProductToAdd(null);
      setNewListName('');
      return;
    }

    const product = selectedProductToAdd?.products ?? selectedProductToAdd?.deal?.products ?? selectedProductToAdd;
    await addItemToList(listId, {
      product_id: productId,
      name: product?.name ?? 'Unknown product',
      brand: product?.brand,
      category: product?.category,
      unit: product?.unit,
      image_url: product?.image_url,
      description: product?.description,
    });

    setListSelectionVisible(false);
    setSelectedProductToAdd(null);
    setNewListName('');
  };

  const handleCreateListFromModal = async () => {
    const trimmedName = newListName.trim();
    if (!trimmedName) {
      Alert.alert('List name required', 'Enter a name for your new list first.');
      return;
    }

    setIsCreatingList(true);
    try {
      const newList = await createList(trimmedName);
      if (!newList) {
        Alert.alert('Unable to create list', 'Please try again in a moment.');
        return;
      }

      handleSelectList(newList.list_id);
    } finally {
      setIsCreatingList(false);
    }
  };

  const handleToggleFavourite = (item: any) => {
    const productId =
      item?.product_id ??
      item?.deal?.product_id ??
      item?.deal?.products?.product_id;

    if (!productId) {
      console.warn('Cannot toggle favourite: missing product_id');
      return;
    }

    if (isFavourite(productId)) {
      removeFromFavourites(productId);
    } else {
      const product = item?.products ?? item?.deal?.products ?? item;
      addToFavourites({
        product_id: productId,
        name: product?.name ?? 'Unknown product',
        brand: product?.brand,
        category: product?.category,
        unit: product?.unit,
        image_url: product?.image_url,
        description: product?.description,
        deal:
          item?.deal
            ? {
                deal_id: Number(item.deal.deal_id),
                product_id: Number(item.deal.product_id ?? productId),
                retailer_id: Number(item.deal.retailer_id || 0),
                supermarket_id: null,
                deal_price: Number(item.deal.deal_price || 0),
                original_price: item.deal.original_price ? Number(item.deal.original_price) : null,
                discount: item.deal.discount ? Number(item.deal.discount) : null,
                start_date: item.deal.start_date,
                end_date: item.deal.end_date,
                title: item.deal.title,
                retailer_name: item.deal.retailers?.name || item.deal.retailer_name,
                supermarket_name: item.deal.retailers?.name || item.deal.supermarket_name,
                product_name: product?.name,
                category: product?.category || null,
                brand: product?.brand || null,
              }
            : undefined,
      });
    }
  };

  const toNumber = useCallback((value: unknown) => {
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : null;
    }

    if (typeof value === 'string') {
      const cleaned = value.replace(/[^0-9.-]/g, '');
      const parsed = Number(cleaned);
      return Number.isFinite(parsed) ? parsed : null;
    }

    return null;
  }, []);

  const filteredCategoryOptions = useMemo(() => {
    const normalized = categorySearchQuery.trim().toLowerCase();
    if (!normalized) return categories;

    return categories.filter((category) => category.toLowerCase().includes(normalized));
  }, [categories, categorySearchQuery]);

  const homeDeals = useMemo(() => activeDeals.slice(0, 10), [activeDeals]);
  const handleOpenAllDeals = useCallback(() => {
    setAllDealsVisible(true);
  }, []);
  const retailerSections = useMemo(() => {
    const today = new Date().toISOString().split('T')[0];
    const sections = new Map<
      number,
      {
        retailerId: number;
        retailerName: string;
        groups: {
          active: Array<RetailerDeals & { status: 'Active' | 'Upcoming' | 'Past'; isActive: boolean }>;
          upcoming: Array<RetailerDeals & { status: 'Active' | 'Upcoming' | 'Past'; isActive: boolean }>;
          previous: Array<RetailerDeals & { status: 'Active' | 'Upcoming' | 'Past'; isActive: boolean }>;
        };
      }
    >();

    retailerDeals.forEach((deal) => {
      const isActive = deal.start_date <= today && deal.end_date >= today;
      const isUpcoming = deal.start_date > today;
      const status: 'Active' | 'Upcoming' | 'Past' = isActive ? 'Active' : isUpcoming ? 'Upcoming' : 'Past';
      const current = sections.get(deal.retailer_id) || {
        retailerId: deal.retailer_id,
        retailerName: deal.retailer_name,
        groups: {
          active: [],
          upcoming: [],
          previous: [],
        },
      };

      const entry = {
        ...deal,
        isActive,
        status,
      };

      if (isActive) {
        current.groups.active.push(entry);
      } else if (isUpcoming) {
        current.groups.upcoming.push(entry);
      } else {
        current.groups.previous.push(entry);
      }

      sections.set(deal.retailer_id, current);
    });

    return Array.from(sections.values())
      .map((section) => ({
        ...section,
        groups: {
          active: section.groups.active.sort((a, b) => new Date(a.start_date).getTime() - new Date(b.start_date).getTime()),
          upcoming: section.groups.upcoming.sort((a, b) => new Date(a.start_date).getTime() - new Date(b.start_date).getTime()),
          previous: section.groups.previous.sort((a, b) => new Date(b.start_date).getTime() - new Date(a.start_date).getTime()),
        },
      }))
      .sort((a, b) => a.retailerName.localeCompare(b.retailerName));
  }, [retailerDeals]);

  const getDiscountLabel = useCallback((product: CheapestProduct) => {
    const directDiscount = toNumber(product.discount);
    if (directDiscount !== null && directDiscount > 0) {
      return Math.round(directDiscount) + '% OFF';
    }

    const original = toNumber(product.original_price);
    const cheapest = toNumber(product.cheapest_price);
    if (original === null || cheapest === null || original <= cheapest || original <= 0) {
      return null;
    }

    const computedDiscount = Math.round(((original - cheapest) / original) * 100);
    return computedDiscount > 0 ? computedDiscount + '% OFF' : null;
  }, [toNumber]);
  const formatSavings = useCallback((product: CheapestProduct) => {
    const savingsRaw = toNumber(product.savings);
    let savingsValue = savingsRaw ?? null;

    if (savingsValue === null || savingsValue <= 0) {
      const original = toNumber(product.original_price);
      const cheapest = toNumber(product.cheapest_price);
      if (original !== null && cheapest !== null) {
        savingsValue = original - cheapest;
      }
    }

    if (savingsValue === null || !Number.isFinite(savingsValue) || savingsValue <= 0) {
      return null;
    }

    if (savingsValue < 1) {
      return 'Rs ' + savingsValue.toFixed(1);
    }

    return 'Rs ' + Math.round(savingsValue);
  }, [toNumber]);

  if (isLoading) {
    return (
      <View style={styles.loaderWrapper}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>Loading deals...</Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} colors={[colors.primary]} />}
      showsVerticalScrollIndicator={false}
    >
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.locationContainer}>
          <Text style={styles.locationLabel}>Your Location</Text>
          <View style={styles.locationRow}>
            <Ionicons name="location" size={16} color="#fff" />
            <Text style={styles.locationText} numberOfLines={2}>{userLocation}</Text>
          </View>
        </View>
        <Pressable style={styles.notificationButton}>
          <Ionicons name="notifications-outline" size={24} color="#fff" />
        </Pressable>
        <Text style={styles.mainTitle}>Product{'\n'}Promo</Text>
      </View>

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <Ionicons name="search" size={20} color={colors.icon} style={styles.searchIcon} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search products, brands..."
          placeholderTextColor={colors.placeholder}
          value={searchInputValue}
          onChangeText={setSearchInputValue}
          returnKeyType="search"
          onSubmitEditing={handleSearchSubmit}
        />
        <Pressable style={styles.searchSubmitButton} onPress={handleSearchSubmit}>
          <Ionicons name="arrow-forward" size={18} color="#fff" />
        </Pressable>
      </View>
      {/* Categories */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Categories</Text>
        <Pressable style={styles.filterButton} onPress={() => setCategoryFilterVisible(true)}>
          <Ionicons name="options-outline" size={16} color={colors.primary} />
          <Text style={styles.filterButtonText}>{selectedCategoryLabel === 'All' ? 'Filter' : selectedCategoryLabel}</Text>
        </Pressable>
      </View>

      {selectedCategoryLabel !== 'All' ? (
        <View style={styles.activeFilterRow}>
          <View style={styles.activeFilterBadge}>
            <View style={styles.activeFilterIconWrap}>
              <Ionicons name="pricetag-outline" size={14} color={colors.primary} />
            </View>
            <View style={styles.activeFilterTextWrap}>
              <Text style={styles.activeFilterLabel}>Active category</Text>
              <Text style={styles.activeFilterValue} numberOfLines={1}>{selectedCategoryLabel}</Text>
            </View>
          </View>
          <Pressable style={styles.clearFilterButton} onPress={() => setSelectedCategory('All')}>
            <Ionicons name="close" size={14} color={colors.primary} />
            <Text style={styles.clearFilterText}>Clear</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Cheapest Products Section */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Cheapest Deals</Text>
        {activeDeals.length > homeDeals.length ? (
          <Pressable style={styles.seeAllButton} onPress={handleOpenAllDeals} hitSlop={10}>
            <Text style={styles.seeAllText}>View all</Text>
          </Pressable>
        ) : null}
      </View>

      {homeDeals.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Text style={styles.emptyText}>No active deals found</Text>
        </View>
      ) : (
        <View style={styles.productsGrid}>
          {homeDeals.map((deal) => (
            <View key={`${deal.deal_id}-${deal.product_id}`} style={styles.modalDealCard}>
              <DealCard
                deal={deal}
                onPress={() =>
                  handleProductPress({
                    product_id: deal.products?.product_id ?? deal.product_id,
                    deal_id: deal.deal_id,
                    name: deal.products?.name || deal.title || 'Unknown product',
                    brand: deal.products?.brand,
                    category: deal.products?.category,
                    unit: deal.products?.unit,
                    image_url: deal.products?.image_url,
                    description: deal.products?.description,
                    cheapest_price: deal.deal_price,
                    original_price: deal.original_price,
                    discount: deal.discount,
                    store_name: deal.retailers?.name || 'Unknown Store',
                    retailer_id: deal.retailer_id,
                  })
                }
                onToggleFavourite={() => handleToggleFavourite({ deal })}
                onAddToList={() => handleAddToList({ deal })}
                isFavourite={isFavourite(deal.products?.product_id ?? deal.product_id)}
                isInList={isInList(deal.products?.product_id ?? deal.product_id)}
              />
            </View>
          ))}
        </View>
      )}

      <Modal
        visible={allDealsVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setAllDealsVisible(false)}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <View>
              <Text style={styles.modalTitle}>All Deals</Text>
              <Text style={styles.modalSubtitle}>Cheapest active deals across supermarkets</Text>
            </View>
            <Pressable onPress={() => setAllDealsVisible(false)}>
              <Ionicons name="close" size={28} color={colors.text} />
            </Pressable>
          </View>

          <FlatList
            data={activeDeals}
            keyExtractor={(item) => `${item.deal_id}-${item.product_id}`}
            numColumns={2}
            renderItem={({ item }) => (
              <View style={styles.modalDealCard}>
                <DealCard
                  deal={item}
                  onPress={() =>
                    handleProductPress({
                      product_id: item.products?.product_id ?? item.product_id,
                      deal_id: item.deal_id,
                      name: item.products?.name || item.title || 'Unknown product',
                      brand: item.products?.brand,
                      category: item.products?.category,
                      unit: item.products?.unit,
                      image_url: item.products?.image_url,
                      description: item.products?.description,
                      cheapest_price: item.deal_price,
                      original_price: item.original_price,
                      discount: item.discount,
                      store_name: item.retailers?.name || 'Unknown Store',
                      retailer_id: item.retailer_id,
                    })
                  }
                  onToggleFavourite={() => handleToggleFavourite({ deal: item })}
                  onAddToList={() => handleAddToList({ deal: item })}
                  isFavourite={isFavourite(item.products?.product_id ?? item.product_id)}
                  isInList={isInList(item.products?.product_id ?? item.product_id)}
                />
              </View>
            )}
            contentContainerStyle={styles.modalContent}
            columnWrapperStyle={styles.modalRow}
          />
        </View>
      </Modal>

      {/* Current Deals Section */}
      <View style={[styles.sectionHeader, { marginTop: 24 }]}>
        <Text style={styles.sectionTitle}>Current Deals</Text>
      </View>

      <View style={styles.dealFilterTabs}>
        {(['Active', 'Previous'] as const).map((filter) => (
          <Pressable
            key={filter}
            style={[
              styles.dealFilterTab,
              dealFilter === filter && styles.dealFilterTabActive,
            ]}
            onPress={() => setDealFilter(filter)}
          >
            <Text
              style={[
                styles.dealFilterTabText,
                dealFilter === filter && styles.dealFilterTabTextActive,
              ]}
            >
              {filter}
            </Text>
          </Pressable>
        ))}
      </View>

      {retailerSections.map((section) => (
        <View key={section.retailerId} style={styles.retailerSection}>
          <Text style={styles.retailerSectionTitle}>{section.retailerName}</Text>
          {[
            { key: 'active', label: 'Active', items: section.groups.active },
            { key: 'upcoming', label: 'Upcoming', items: section.groups.upcoming },
            { key: 'previous', label: 'Previous', items: section.groups.previous },
          ]
            .filter((group) => {
              if (dealFilter === 'Active') {
                return group.key === 'active' && group.items.length > 0;
              }

              return group.key === 'previous' && group.items.length > 0;
            })
            .map((group) => (
              <View key={`${section.retailerId}-${group.key}`} style={styles.dealGroup}>
                <Text style={styles.dealGroupTitle}>{group.label}</Text>
                {group.items.map((retailer, index) => (
                  <Pressable
                    key={`${retailer.retailer_id}-${retailer.start_date}-${retailer.end_date}`}
                    style={[
                      styles.retailerDealRow,
                      retailer.isActive && styles.retailerDealRowActive,
                      group.key === 'previous' && styles.retailerDealRowPast,
                      index > 0 && styles.retailerDealRowSecondary,
                    ]}
                    onPress={() => handleRetailerDealPress(retailer)}
                  >
                    <View style={styles.retailerDealRowTop}>
                      <View
                        style={[
                          styles.statusBadge,
                          retailer.status === 'Active'
                            ? styles.statusBadgeActive
                            : retailer.status === 'Upcoming'
                            ? styles.statusBadgeUpcoming
                            : styles.statusBadgePast,
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusBadgeText,
                            retailer.status === 'Active'
                              ? styles.statusBadgeTextActive
                              : retailer.status === 'Upcoming'
                              ? styles.statusBadgeTextUpcoming
                              : styles.statusBadgeTextPast,
                          ]}
                        >
                          {retailer.status}
                        </Text>
                      </View>
                      <Ionicons
                        name="chevron-forward"
                        size={16}
                        color={retailer.status === 'Active' ? colors.primary : colors.textMuted}
                      />
                    </View>

                    <View style={styles.retailerDealCompactMeta}>
                      <View style={styles.metaPill}>
                        <Ionicons name="calendar-outline" size={13} color={colors.textSecondary} />
                        <Text style={styles.metaPillText}>{retailer.dateRange}</Text>
                      </View>
                      <View style={styles.metaPill}>
                        <Ionicons name="pricetags-outline" size={13} color={colors.textSecondary} />
                        <Text style={styles.metaPillText}>{retailer.deal_count} products</Text>
                      </View>
                    </View>
                  </Pressable>
                ))}
              </View>
            ))}
        </View>
      ))}

      {/* Retailer Deals Modal */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <View>
              <Text style={styles.modalTitle}>{selectedRetailer?.deal_title}</Text>
              <Text style={styles.modalSubtitle}>{selectedRetailer?.retailer_name}</Text>
            </View>
            <Pressable onPress={() => setModalVisible(false)}>
              <Ionicons name="close" size={28} color={colors.text} />
            </Pressable>
          </View>

          {loadingRetailerDeals ? (
            <View style={styles.modalLoading}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : (
            <FlatList
              data={retailerDealsData}
              keyExtractor={(item) => item.deal_id.toString()}
              numColumns={2}
              renderItem={({ item }) => (
                <View style={styles.modalDealCard}>
                  <DealCard
                    deal={item}
                    onPress={() => handleDealPress(item)}
                    onToggleFavourite={() => handleToggleFavourite({ deal: item })}
                    onAddToList={() => handleAddToList({ deal: item })}
                  />
                </View>
              )}
              contentContainerStyle={styles.modalContent}
              columnWrapperStyle={styles.modalRow}
            />
          )}
        </View>
      </Modal>

      {/* Category Filter Modal */}
      <Modal
        visible={categoryFilterVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCategoryFilterVisible(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setCategoryFilterVisible(false)}
        >
          <Pressable style={styles.filterModal} onPress={(e) => e.stopPropagation()}>
            <View style={styles.filterModalHeader}>
              <Text style={styles.filterModalTitle}>Filter Categories</Text>
              <Pressable onPress={() => setCategoryFilterVisible(false)}>
                <Ionicons name="close" size={22} color={colors.text} />
              </Pressable>
            </View>
            <View style={styles.filterSearchContainer}>
              <Ionicons name="search" size={18} color={colors.icon} style={styles.searchIcon} />
              <TextInput
                style={styles.filterSearchInput}
                placeholder="Search categories"
                placeholderTextColor={colors.placeholder}
                value={categorySearchQuery}
                onChangeText={setCategorySearchQuery}
              />
            </View>
            <ScrollView style={styles.filterOptionsScroll} showsVerticalScrollIndicator={false}>
              {filteredCategoryOptions.map((category) => (
                <Pressable
                  key={category}
                  style={styles.filterOptionRow}
                  onPress={() => {
                    setSelectedCategory(category);
                    setCategoryFilterVisible(false);
                    setCategorySearchQuery('');
                  }}
                >
                  <Text
                    style={[
                      styles.filterOptionText,
                      category === selectedCategory && styles.filterOptionTextActive,
                    ]}
                  >
                    {category}
                  </Text>
                  {category === selectedCategory ? (
                    <Ionicons name="checkmark-circle" size={20} color={colors.primary} />
                  ) : null}
                </Pressable>
              ))}
              {filteredCategoryOptions.length === 0 ? (
                <View style={styles.filterEmptyState}>
                  <Text style={styles.filterEmptyText}>No categories found</Text>
                </View>
              ) : null}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
      {/* List Selection Modal */}
      <Modal
        visible={listSelectionVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setListSelectionVisible(false);
          setNewListName('');
        }}
      >
        <Pressable 
          style={styles.modalOverlay} 
          onPress={() => {
            setListSelectionVisible(false);
            setNewListName('');
          }}
        >
          <View style={styles.listModal}>
            <Text style={styles.listModalTitle}>Add to List</Text>
            <View style={styles.createListCard}>
              <Text style={styles.createListLabel}>Create a new list</Text>
              <View style={styles.createListRow}>
                <TextInput
                  style={styles.createListInput}
                  placeholder="e.g. Weekly Groceries"
                  placeholderTextColor={colors.placeholder}
                  value={newListName}
                  onChangeText={setNewListName}
                />
                <Pressable
                  style={[styles.createListButton, isCreatingList && styles.createListButtonDisabled]}
                  onPress={handleCreateListFromModal}
                  disabled={isCreatingList}
                >
                  {isCreatingList ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <>
                      <Ionicons name="add" size={16} color="#fff" />
                      <Text style={styles.createListButtonText}>Create</Text>
                    </>
                  )}
                </Pressable>
              </View>
            </View>
            <Text style={styles.listSectionHint}>
              {lists.length > 0 ? 'Or add to an existing list' : 'No list yet. Create one above to add this product.'}
            </Text>
            <ScrollView style={styles.listScrollView}>
              {lists.map((list) => (
                <Pressable
                  key={list.list_id}
                  style={styles.listItem}
                  onPress={() => handleSelectList(list.list_id)}
                >
                  <Text style={styles.listItemText}>{list.list_name}</Text>
                  <Ionicons name="chevron-forward" size={20} color={colors.icon} />
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>

      {/* Product Comparison Modal */}
      {selectedProductId && (
        <ProductComparisonModal
          visible={comparisonModalVisible}
          productId={selectedProductId}
          initialProduct={selectedComparisonProduct}
          comparisonPool={activeDeals as any}
          onClose={() => {
            setComparisonModalVisible(false);
            setSelectedProductId(null);
            setSelectedComparisonProduct(null);
          }}
          onAddToList={(deal) => {
            setSelectedProductToAdd({ deal });
            setListSelectionVisible(true);
          }}
          onToggleFavourite={(deal) => handleToggleFavourite({ deal })}
          isFavouriteDeal={(deal) => isFavourite(Number(deal.product_id))}
        />
      )}
    </ScrollView>
  );
}

const createStyles = (colors: typeof Colors.light, colorScheme: 'light' | 'dark') =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    header: {
      backgroundColor: colors.primary,
      paddingHorizontal: 20,
      paddingTop: 50,
      paddingBottom: 100,
      borderBottomLeftRadius: 24,
      borderBottomRightRadius: 24,
    },
    locationContainer: {
      marginBottom: 24,
      paddingRight: 50,
      flex: 1,
    },
    locationLabel: {
      fontSize: 12,
      color: 'rgba(255, 255, 255, 0.8)',
      marginBottom: 2,
    },
    locationRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      flexWrap: 'wrap',
    },
    locationText: {
      fontSize: 14,
      fontWeight: '600',
      color: '#fff',
      flex: 1,
    },
    notificationButton: {
      position: 'absolute',
      right: 20,
      top: 50,
    },
    mainTitle: {
      fontSize: 28,
      fontWeight: '700',
      color: '#fff',
      lineHeight: 36,
    },
    searchContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.card,
      borderRadius: 12,
      paddingHorizontal: 16,
      paddingVertical: 12,
      marginHorizontal: 20,
      marginTop: -50,
      marginBottom: 16,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.1,
      shadowRadius: 8,
      elevation: 3,
    },
    searchIcon: {
      marginRight: 8,
    },
    searchInput: {
      flex: 1,
      fontSize: 16,
      color: colors.text,
    },
    searchSubmitButton: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
      marginLeft: 10,
    },
    categoriesContainer: {
      marginBottom: 16,
    },
    categoriesContent: {
      paddingHorizontal: 20,
      gap: 8,
    },
    categoryChip: {
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 20,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      flexShrink: 0,
      alignSelf: 'flex-start',
    },
    categoryChipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    categoryText: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.text,
    },
    categoryTextActive: {
      color: '#fff',
    },
    filterButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colorScheme === 'dark' ? colors.surface : colors.primary + '12',
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    filterButtonText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.primary,
    },
    activeFilterRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 20,
      marginBottom: 16,
      gap: 10,
    },
    activeFilterBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colorScheme === 'dark' ? colors.surface : colors.primary + '10',
      borderRadius: 18,
      paddingHorizontal: 10,
      paddingVertical: 9,
      borderWidth: 1,
      borderColor: colorScheme === 'dark' ? colors.cardBorder : colors.primary + '24',
      flex: 1,
      minWidth: 0,
    },
    activeFilterIconWrap: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colorScheme === 'dark' ? colors.card : colors.primary + '16',
      marginRight: 10,
    },
    activeFilterTextWrap: {
      flex: 1,
      minWidth: 0,
    },
    activeFilterLabel: {
      fontSize: 10,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 0.4,
      color: colors.primary,
    },
    activeFilterValue: {
      color: colors.text,
      fontWeight: '700',
      fontSize: 14,
    },
    categoryChipMuted: {
      backgroundColor: colors.surface,
      borderColor: colors.cardBorder,
    },
    categoryTextMuted: {
      color: colors.text,
    },
    clearFilterButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingVertical: 8,
      paddingHorizontal: 12,
      marginLeft: 'auto',
      borderRadius: 999,
      backgroundColor: colorScheme === 'dark' ? colors.surface : colors.card,
      borderWidth: 1,
      borderColor: colorScheme === 'dark' ? colors.cardBorder : colors.primary + '20',
    },
    clearFilterText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.primary,
    },
    filterModal: {
      backgroundColor: colors.card,
      borderRadius: 20,
      padding: 20,
      marginHorizontal: 20,
      maxHeight: '72%',
    },
    filterModalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 16,
    },
    filterModalTitle: {
      fontSize: 20,
      fontWeight: '700',
      color: colors.text,
    },
    filterSearchContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      marginBottom: 14,
    },
    filterSearchInput: {
      flex: 1,
      fontSize: 15,
      color: colors.text,
    },
    filterOptionsScroll: {
      maxHeight: 420,
    },
    filterOptionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 14,
      borderBottomWidth: 1,
      borderBottomColor: colors.cardBorder,
    },
    filterOptionText: {
      fontSize: 15,
      color: colors.text,
    },
    filterOptionTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    filterEmptyState: {
      paddingVertical: 24,
      alignItems: 'center',
    },
    filterEmptyText: {
      fontSize: 14,
      color: colors.textMuted,
    },
    sectionHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 20,
      marginBottom: 16,
    },
    sectionTitle: {
      fontSize: 20,
      fontWeight: '700',
      color: colors.text,
    },
    seeAllText: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.primary,
    },
    seeAllButton: {
      paddingHorizontal: 8,
      paddingVertical: 4,
    },
    emptyContainer: {
      padding: 40,
      alignItems: 'center',
    },
    emptyText: {
      fontSize: 16,
      color: colors.textMuted,
    },
    productsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      paddingHorizontal: 12,
      gap: 8,
    },
    productCard: {
      width: '48%',
      backgroundColor: colors.card,
      borderRadius: 16,
      padding: 12,
      paddingTop: 42,
      marginBottom: 8,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.05,
      shadowRadius: 4,
      elevation: 2,
    },
    productImage: {
      width: '100%',
      height: 120,
      borderRadius: 12,
      marginBottom: 8,
    },
    productImagePlaceholder: {
      width: '100%',
      height: 120,
      borderRadius: 12,
      backgroundColor: colors.surface,
      justifyContent: 'center',
      alignItems: 'center',
      marginBottom: 8,
    },
    placeholderText: {
      fontSize: 24,
      fontWeight: '700',
      color: colors.placeholder,
    },
    favoriteButton: {
      position: 'absolute',
      top: 12,
      right: 20,
      backgroundColor: colors.cardBackground,
      width: 32,
      height: 32,
      borderRadius: 16,
      justifyContent: 'center',
      alignItems: 'center',
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.1,
      shadowRadius: 2,
      elevation: 2,
    },
    productInfo: {
      flex: 1,
      paddingBottom: 40,
    },
    productDiscountBadge: {
      position: 'absolute',
      top: 12,
      left: 12,
      backgroundColor: colors.danger,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 999,
      zIndex: 2,
      maxWidth: '55%',
    },
    productDiscountText: {
      fontSize: 11,
      fontWeight: '700',
      color: '#fff',
    },
    productName: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.text,
      marginBottom: 4,
      minHeight: 36,
    },
    productCategory: {
      fontSize: 12,
      color: colors.textMuted,
      marginBottom: 6,
    },

    priceRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: 4,
    },
    productPrice: {
      fontSize: 20,
      fontWeight: '700',
      color: colors.text,
    },
    originalPrice: {
      fontSize: 11,
      color: colors.textMuted,
    },

    savingsLabel: {
      backgroundColor: colors.success,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
      alignSelf: 'flex-start',
      marginBottom: 6,
      minWidth: 92,
    },
    savingsText: {
      fontSize: 12,
      fontWeight: '700',
      color: '#fff',
    },
    storeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: 8,
    },
    storeBadge: {
      backgroundColor: colorScheme === 'dark' ? colors.surface : colors.primary + '15',
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 6,
      maxWidth: '100%',
    },
    storeName: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.primary,
    },
    productMeta: {
      fontSize: 11,
      color: colors.textMuted,
      marginBottom: 8,
    },
    addButton: {
      position: 'absolute',
      bottom: 12,
      right: 12,
    },
    dealCard: {
      backgroundColor: colors.card,
      borderRadius: 16,
      marginHorizontal: 20,
      marginBottom: 12,
      padding: 16,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.05,
      shadowRadius: 4,
      elevation: 2,
    },
    dealCardContent: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    dealInfo: {
      flex: 1,
    },
    dealTitle: {
      fontSize: 18,
      fontWeight: '700',
      color: colors.text,
      marginBottom: 4,
    },
    dealSubtitle: {
      fontSize: 14,
      color: colors.textMuted,
      marginBottom: 4,
    },
    dealValidity: {
      fontSize: 12,
      color: colors.textMuted,
      marginBottom: 4,
    },
    dealCount: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.primary,
    },
    dealIcon: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colorScheme === 'dark' ? colors.surface : colors.primary + '15',
      justifyContent: 'center',
      alignItems: 'center',
    },
    retailerSection: {
      marginHorizontal: 20,
      marginBottom: 18,
    },
    retailerSectionTitle: {
      fontSize: 20,
      fontWeight: '700',
      color: colors.text,
      marginBottom: 10,
    },
    dealFilterTabs: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 20,
      marginBottom: 14,
      width: '100%',
    },
    dealFilterTab: {
      flex: 1,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 14,
      backgroundColor: colorScheme === 'dark' ? colors.surface : '#eef2f6',
      alignItems: 'center',
      justifyContent: 'center',
    },
    dealFilterTabActive: {
      backgroundColor: colorScheme === 'dark' ? colors.primary + '33' : colors.primary + '18',
    },
    dealFilterTabText: {
      fontSize: 15,
      fontWeight: '600',
      color: colors.textSecondary,
      textAlign: 'center',
      includeFontPadding: false,
    },
    dealFilterTabTextActive: {
      color: colors.primary,
    },
    dealGroup: {
      marginBottom: 12,
    },
    dealGroupTitle: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: 8,
    },
    retailerDealRow: {
      borderRadius: 14,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      backgroundColor: colors.card,
      marginBottom: 8,
    },
    retailerDealRowActive: {
      backgroundColor: colorScheme === 'dark' ? colors.card : '#f7fbff',
      borderColor: colorScheme === 'dark' ? colors.primary + '55' : '#cfe3f5',
    },
    retailerDealRowPast: {
      backgroundColor: colorScheme === 'dark' ? colors.surface : '#f7f8fa',
    },
    retailerDealRowSecondary: {
      opacity: 0.88,
    },
    retailerDealRowTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 8,
    },
    retailerDealCompactMeta: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    metaPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colorScheme === 'dark' ? colors.surface : '#f1f5f9',
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    metaPillText: {
      fontSize: 12,
      color: colors.textSecondary,
    },
    statusBadge: {
      borderRadius: 999,
      paddingHorizontal: 4,
      paddingVertical: 4,
    },
    statusBadgeActive: {
      backgroundColor: colorScheme === 'dark' ? colors.primary + '33' : colors.primary + '16',
    },
    statusBadgeUpcoming: {
      backgroundColor: colorScheme === 'dark' ? colors.warning + '33' : '#fff4d6',
    },
    statusBadgePast: {
      backgroundColor: colorScheme === 'dark' ? colors.surface : '#eceff3',
    },
    statusBadgeText: {
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 0.2,
    },
    statusBadgeTextActive: {
      color: colors.primary,
    },
    statusBadgeTextUpcoming: {
      color: colorScheme === 'dark' ? colors.warning : '#a16207',
    },
    statusBadgeTextPast: {
      color: colors.textMuted,
    },
    loaderWrapper: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
    },
    loadingText: {
      marginTop: 12,
      fontSize: 16,
      color: colors.textMuted,
    },
    modalContainer: {
      flex: 1,
      backgroundColor: colors.background,
    },
    modalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingTop: 60,
      paddingBottom: 16,
      backgroundColor: colors.card,
      borderBottomWidth: 1,
      borderBottomColor: colors.cardBorder,
    },
    modalTitle: {
      fontSize: 20,
      fontWeight: '700',
      color: colors.text,
      marginBottom: 4,
    },
    modalSubtitle: {
      fontSize: 14,
      color: colors.textMuted,
    },
    modalLoading: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
    },
    modalContent: {
      padding: 16,
      paddingBottom: 32,
    },
    modalRow: {
      justifyContent: 'space-between',
    },
    modalDealCard: {
      width: '48%',
      marginBottom: 16,
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.5)',
      justifyContent: 'flex-end',
    },
    listModal: {
      backgroundColor: colors.card,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      maxHeight: '70%',
      padding: 20,
    },
    listModalTitle: {
      fontSize: 20,
      fontWeight: '600',
      color: colors.text,
      marginBottom: 16,
    },
    listScrollView: {
      maxHeight: 400,
    },
    createListCard: {
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      backgroundColor: colorScheme === 'dark' ? colors.surface : colors.background,
      padding: 14,
      marginBottom: 12,
    },
    createListLabel: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.text,
      marginBottom: 10,
    },
    createListRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    createListInput: {
      flex: 1,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      backgroundColor: colors.card,
      paddingHorizontal: 12,
      paddingVertical: 11,
      fontSize: 14,
      color: colors.text,
    },
    createListButton: {
      minWidth: 100,
      height: 44,
      borderRadius: 12,
      backgroundColor: colors.primary,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingHorizontal: 12,
    },
    createListButtonDisabled: {
      opacity: 0.7,
    },
    createListButtonText: {
      fontSize: 13,
      fontWeight: '700',
      color: '#fff',
    },
    listSectionHint: {
      fontSize: 13,
      color: colors.textMuted,
      marginBottom: 8,
    },
    listItem: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 16,
      borderBottomWidth: 1,
      borderBottomColor: colors.cardBorder,
    },
    listItemText: {
      fontSize: 16,
      fontWeight: '600',
      color: colors.text,
    },
  });





function normalizeImageUrl(rawUrl?: string) {
  if (!rawUrl) return undefined;

  const cleaned = rawUrl.trim();
  if (!cleaned || cleaned.startsWith('data:')) return undefined;

  if (/^https?:\/\//i.test(cleaned)) {
    return encodeURI(cleaned);
  }

  if (cleaned.startsWith('//')) {
    return encodeURI(`https:${cleaned}`);
  }

  const supabaseBase = (process.env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
  if (!supabaseBase) return undefined;

  if (cleaned.startsWith('/storage/')) {
    return encodeURI(`${supabaseBase}${cleaned}`);
  }

  if (cleaned.startsWith('storage/')) {
    return encodeURI(`${supabaseBase}/${cleaned}`);
  }

  if (cleaned.startsWith('/')) {
    return encodeURI(`${supabaseBase}${cleaned}`);
  }

  return encodeURI(`${supabaseBase}/storage/v1/object/public/${cleaned}`);
}































