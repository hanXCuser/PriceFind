import { StyleSheet, Text, View, Alert, ActivityIndicator, Pressable } from 'react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import MapView, { Marker } from 'react-native-maps';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/contexts/ThemeContext';
import { useList } from '@/contexts/ListContext';
import { Colors } from '@/constants/theme';
import { fetchStoreRecommendationForProducts, StoreRecommendation } from '@/utils/deal-insights';

type LocationType = {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
};

type Branch = {
  supermarket_id: number;
  retailer_id?: number;
  branch_name?: string;
  address?: string;
  latitude: number;
  longitude: number;
  retailer_name?: string;
  dealCount?: number;
};

type BranchWithDistance = Branch & {
  distanceKm: number;
};

const TOP_DEALS_COLOR = '#ef4444';
const LIST_STORE_COLOR = '#14b8a6';
const DEFAULT_REGION: LocationType = {
  latitude: -20.1609,
  longitude: 57.5012,
  latitudeDelta: 0.12,
  longitudeDelta: 0.12,
};

export default function MapScreen() {
  const { colorScheme } = useTheme();
  const { currentList } = useList();
  const colors = Colors[colorScheme];
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [location, setLocation] = useState<LocationType | null>(null);
  const [hasLocationPermission, setHasLocationPermission] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [mapReady, setMapReady] = useState(false);
  const [isInfoCardMinimized, setIsInfoCardMinimized] = useState(false);
  const [topDealRetailer, setTopDealRetailer] = useState<{ retailerId: number; retailerName: string; goodDealsCount: number } | null>(null);
  const [bestStoreForList, setBestStoreForList] = useState<StoreRecommendation | null>(null);
  const mapRef = useRef<MapView | null>(null);

  useEffect(() => {
    (async () => {
      try {
        await loadBranches();

        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
          setHasLocationPermission(false);
          setErrorMsg('Permission to access location was denied');
          setIsLoading(false);
          return;
        }

        setHasLocationPermission(true);
        const currentLocation =
          (await Location.getLastKnownPositionAsync()) ||
          (await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
          }));

        setLocation({
          latitude: currentLocation.coords.latitude,
          longitude: currentLocation.coords.longitude,
          latitudeDelta: 0.01,
          longitudeDelta: 0.01,
        });
        setIsLoading(false);
      } catch (error) {
        console.error('Error getting location:', error);
        setHasLocationPermission(false);
        setErrorMsg('Failed to get location');
        setIsLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    const loadBestStore = async () => {
      const productIds = (currentList?.items || []).map((item) => item.product_id).filter(Boolean);
      if (!location || productIds.length === 0) {
        setBestStoreForList(null);
        return;
      }

      const nextStore = await fetchStoreRecommendationForProducts(productIds, {
        latitude: location.latitude,
        longitude: location.longitude,
      });
      setBestStoreForList(nextStore);
    };

    loadBestStore();
  }, [currentList?.items, location]);

  const branchesWithDistance = useMemo(() => {
    if (!location) return [];

    return branches
      .map((branch) => ({
        ...branch,
        distanceKm: getDistanceKm(location.latitude, location.longitude, branch.latitude, branch.longitude),
      }))
      .sort((a, b) => {
        const aList = bestStoreForList && a.retailer_id === bestStoreForList.retailerId ? 1 : 0;
        const bList = bestStoreForList && b.retailer_id === bestStoreForList.retailerId ? 1 : 0;
        if (aList !== bList) return bList - aList;
        return a.distanceKm - b.distanceKm;
      });
  }, [bestStoreForList, branches, location]);

  const nearestBranch = useMemo<BranchWithDistance | null>(() => (branchesWithDistance.length ? branchesWithDistance[0] : null), [branchesWithDistance]);
  const nearestBranches = useMemo(() => branchesWithDistance.slice(0, 3), [branchesWithDistance]);

  const loadBranches = async () => {
    const { data, error } = await supabase
      .from('supermarkets')
      .select(`
        supermarket_id,
        retailer_id,
        branch_name,
        address,
        latitude,
        longitude,
        is_active,
        retailer:retailers (
          name
        )
      `)
      .eq('is_active', true)
      .not('latitude', 'is', null)
      .not('longitude', 'is', null);

    if (error) {
      console.error('Error loading supermarket branches:', error);
      return;
    }

    const today = new Date().toISOString().split('T')[0];
    const { data: dealsData, error: dealsError } = await supabase
      .from('deals')
      .select(`
        retailer_id,
        discount,
        end_date,
        retailers (
          name
        )
      `)
      .gte('end_date', today)
      .not('retailer_id', 'is', null);

    const goodDealsCountByRetailer = new Map<number, { count: number; name: string }>();

    if (!dealsError) {
      (dealsData || []).forEach((deal: any) => {
        const retailerId = Number(deal.retailer_id);
        const discount = Number(deal.discount || 0);
        if (!Number.isFinite(retailerId) || retailerId <= 0 || discount <= 0) return;
        const retailerName = getRetailerName(deal.retailers) || 'Unknown Supermarket';
        const current = goodDealsCountByRetailer.get(retailerId);
        if (!current) {
          goodDealsCountByRetailer.set(retailerId, { count: 1, name: retailerName });
        } else {
          current.count += 1;
        }
      });
    }

    let bestRetailer: { retailerId: number; retailerName: string; goodDealsCount: number } | null = null;
    goodDealsCountByRetailer.forEach((value, key) => {
      if (!bestRetailer || value.count > bestRetailer.goodDealsCount) {
        bestRetailer = { retailerId: key, retailerName: value.name, goodDealsCount: value.count };
      }
    });
    setTopDealRetailer(bestRetailer);

    const mappedBranches: Branch[] = (data || [])
      .map((item: any) => {
        const latitude = Number(item.latitude);
        const longitude = Number(item.longitude);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

        return {
          supermarket_id: item.supermarket_id,
          retailer_id: item.retailer_id,
          branch_name: item.branch_name,
          address: item.address,
          latitude,
          longitude,
          retailer_name: getRetailerName(item.retailer),
          dealCount: goodDealsCountByRetailer.get(Number(item.retailer_id))?.count || 0,
        };
      })
      .filter(Boolean) as Branch[];

    setBranches(mappedBranches);
  };

  const centerOnUserLocation = async () => {
    try {
      const currentLocation =
        (await Location.getLastKnownPositionAsync()) ||
        (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));

      const newRegion = {
        latitude: currentLocation.coords.latitude,
        longitude: currentLocation.coords.longitude,
        latitudeDelta: 0.01,
        longitudeDelta: 0.01,
      };

      setLocation(newRegion);
      if (mapReady) {
        mapRef.current?.animateToRegion(newRegion, 1000);
      }
    } catch (error) {
      console.error('Error centering location:', error);
      Alert.alert('Error', 'Unable to center on your location.');
    }
  };

  useEffect(() => {
    if (!mapReady || !location || branches.length === 0) return;

    const coordinates = [
      { latitude: location.latitude, longitude: location.longitude },
      ...branches
        .filter((branch) => Number.isFinite(branch.latitude) && Number.isFinite(branch.longitude))
        .map((branch) => ({ latitude: branch.latitude, longitude: branch.longitude })),
    ];

    if (coordinates.length < 2) return;

    const timeoutId = setTimeout(() => {
      try {
        mapRef.current?.fitToCoordinates(coordinates, {
          edgePadding: { top: 80, right: 80, bottom: 120, left: 80 },
          animated: true,
        });
      } catch (error) {
        console.error('Error fitting map coordinates:', error);
      }
    }, 250);

    return () => clearTimeout(timeoutId);
  }, [mapReady, location, branches]);

  if (isLoading) {
    return <View style={styles.loadingContainer}><ActivityIndicator size="large" color={colors.accentPrimary} /><Text style={styles.loadingText}>Getting your location...</Text></View>;
  }

  return (
    <View style={styles.container}>
      <MapView
        ref={(ref) => { mapRef.current = ref; }}
        style={styles.map}
        initialRegion={location || DEFAULT_REGION}
        onMapReady={() => setMapReady(true)}
        showsUserLocation={hasLocationPermission && Boolean(location)}
        showsMyLocationButton={false}
        showsCompass
        showsScale
        loadingEnabled
      >
        {location ? (
          <Marker coordinate={{ latitude: location.latitude, longitude: location.longitude }} title="You are here" description="Your current location" />
        ) : null}

        {branchesWithDistance.map((branch) => {
          const isBestForList = Boolean(bestStoreForList && branch.retailer_id === bestStoreForList.retailerId);
          const isTopDeals = Boolean(topDealRetailer && branch.retailer_id === topDealRetailer.retailerId);
          return (
            <Marker
              key={branch.supermarket_id.toString()}
              coordinate={{ latitude: branch.latitude, longitude: branch.longitude }}
              title={`${branch.branch_name || branch.retailer_name || 'Supermarket Branch'}${isBestForList ? ' (Best For List)' : isTopDeals ? ' (Most Deals)' : ''}`}
              description={`${branch.retailer_name ? `${branch.retailer_name} • ` : ''}${branch.address || 'Branch location'} • ${branch.distanceKm.toFixed(1)} km away • ${branch.dealCount || 0} deal(s)`}
              pinColor={getBranchMarkerColor(branch.retailer_name, branch.branch_name, isTopDeals, isBestForList)}
            />
          );
        })}
      </MapView>

      <Pressable
        style={[styles.recenterButton, !hasLocationPermission && styles.recenterButtonDisabled]}
        onPress={centerOnUserLocation}
        disabled={!hasLocationPermission}
      >
        <Ionicons name="locate" size={24} color={colors.accentPrimary} />
      </Pressable>

      {errorMsg ? (
        <View style={styles.locationBanner}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.warning} />
          <Text style={styles.locationBannerText}>
            {errorMsg === 'Permission to access location was denied'
              ? 'Location permission is off. Showing store map without your live location.'
              : 'Unable to retrieve your location. Showing store map with default area.'}
          </Text>
        </View>
      ) : null}

      {isInfoCardMinimized ? (
        <Pressable style={styles.infoToggleButton} onPress={() => setIsInfoCardMinimized(false)}>
          <Ionicons name="chevron-up" size={16} color={colors.accentPrimary} />
          <Text style={styles.infoToggleText}>Show Info</Text>
        </Pressable>
      ) : (
        <View style={styles.infoCard}>
          <View style={styles.infoCardHeader}>
            <Text style={styles.infoTitle}>Your Location</Text>
            <Pressable style={styles.infoCardToggleButton} onPress={() => setIsInfoCardMinimized(true)} hitSlop={8}>
              <Ionicons name="remove" size={20} color={colors.textSecondary} />
            </Pressable>
          </View>

          <Text style={styles.infoText}>
            Latitude: {(location || DEFAULT_REGION).latitude.toFixed(6)}
          </Text>
          <Text style={styles.infoText}>
            Longitude: {(location || DEFAULT_REGION).longitude.toFixed(6)}
          </Text>
          <Text style={styles.infoText}>Branches loaded: {branches.length}</Text>
          {bestStoreForList ? <Text style={styles.infoText}>Best for current list: {bestStoreForList.supermarketName}</Text> : null}
          {nearestBranch ? <Text style={styles.infoText}>Nearest: {nearestBranch.branch_name || nearestBranch.retailer_name || 'Branch'} ({nearestBranch.distanceKm.toFixed(1)} km)</Text> : null}

          {nearestBranches.length > 0 && (
            <View style={styles.nearestListContainer}>
              <Text style={styles.nearestListTitle}>Best nearby branches</Text>
              {nearestBranches.map((branch, index) => {
                const isBestForList = Boolean(bestStoreForList && branch.retailer_id === bestStoreForList.retailerId);
                return (
                  <View key={`${branch.supermarket_id}-${index}`} style={styles.nearestListRow}>
                    <Text style={styles.nearestListText} numberOfLines={1}>{index + 1}. {branch.branch_name || branch.retailer_name || 'Branch'}{isBestForList ? ' (Best for list)' : ''}</Text>
                    <Text style={styles.nearestListDistance}>{branch.distanceKm.toFixed(1)} km</Text>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

function getRetailerName(retailer: any): string | undefined {
  if (!retailer) return undefined;
  if (Array.isArray(retailer)) return retailer[0]?.name;
  return retailer.name;
}

function getBranchMarkerColor(retailerName?: string, branchName?: string, isTopDealsSupermarket?: boolean, isBestForList?: boolean) {
  if (isBestForList) return LIST_STORE_COLOR;
  if (isTopDealsSupermarket) return TOP_DEALS_COLOR;
  const text = `${retailerName || ''} ${branchName || ''}`.toLowerCase();
  if (text.includes('intermart') || text.includes('intermarkt')) return '#10b981';
  if (text.includes('winners')) return '#ef4444';
  if (text.includes('super u') || text.includes('superu')) return '#3b82f6';
  return '#f59e0b';
}

function getDistanceKm(startLat: number, startLng: number, endLat: number, endLng: number) {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const R = 6371;
  const dLat = toRadians(endLat - startLat);
  const dLng = toRadians(endLng - startLng);
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(toRadians(startLat)) * Math.cos(toRadians(endLat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

const createStyles = (colors: typeof Colors.light) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.screenBackground },
  map: { flex: 1 },
  loadingContainer: { flex: 1, backgroundColor: colors.screenBackground, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: 16, fontSize: 16, color: colors.textSecondary },
  errorContainer: { flex: 1, backgroundColor: colors.screenBackground, alignItems: 'center', justifyContent: 'center', padding: 24 },
  errorTitle: { fontSize: 20, fontWeight: '600', color: colors.textPrimary, marginTop: 16, marginBottom: 8 },
  errorText: { fontSize: 14, color: colors.textSecondary, textAlign: 'center' },
  recenterButton: { position: 'absolute', bottom: 120, right: 16, backgroundColor: colors.cardBackground, width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', elevation: 4, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.25, shadowRadius: 4 },
  recenterButtonDisabled: { opacity: 0.45 },
  locationBanner: { position: 'absolute', top: 18, left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.cardBackground, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderColor: colors.warning },
  locationBannerText: { flex: 1, fontSize: 12, color: colors.textSecondary },
  infoCard: { position: 'absolute', bottom: 16, left: 16, right: 16, backgroundColor: colors.cardBackground, padding: 16, borderRadius: 12, elevation: 4, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.25, shadowRadius: 4 },
  infoCardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  infoCardToggleButton: { padding: 2 },
  infoTitle: { fontSize: 16, fontWeight: '600', color: colors.textPrimary, marginBottom: 8 },
  infoText: { fontSize: 14, color: colors.textSecondary, marginBottom: 4 },
  nearestListContainer: { marginTop: 8, borderTopWidth: 1, borderTopColor: colors.borderColor, paddingTop: 8 },
  nearestListTitle: { fontSize: 13, fontWeight: '600', color: colors.textPrimary, marginBottom: 6 },
  nearestListRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4, gap: 8 },
  nearestListText: { flex: 1, fontSize: 12, color: colors.textSecondary },
  nearestListDistance: { fontSize: 12, fontWeight: '600', color: colors.textPrimary },
  infoToggleButton: { position: 'absolute', bottom: 16, left: 16, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.cardBackground, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 8, elevation: 3, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.2, shadowRadius: 2 },
  infoToggleText: { fontSize: 12, fontWeight: '600', color: colors.accentPrimary },
});
