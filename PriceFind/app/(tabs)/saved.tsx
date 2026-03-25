import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View, FlatList, Image, Pressable } from 'react-native';
import { useFavourites } from '@/contexts/FavouritesContext';
import { useTheme } from '@/contexts/ThemeContext';
import { Colors } from '@/constants/theme';
import { useMemo } from 'react';

export default function SavedScreen() {
  const { favouriteItems, removeFromFavourites } = useFavourites();
  const { colorScheme } = useTheme();
  const colors = Colors[colorScheme];
  const styles = useMemo(() => createStyles(colors), [colors]);

  const renderFavouriteItem = ({ item }: { item: any }) => {
    const hasDeal = Boolean(item.deal);
    const imageUri = normalizeImageUrl(item.image_url) || 'https://via.placeholder.com/80';
    const dealStatus = hasDeal ? getDealStatus(item.deal.end_date) : null;

    return (
      <View style={styles.listItem}>
        <Image source={{ uri: imageUri }} style={styles.itemImage} resizeMode="cover" />
        <View style={styles.itemInfo}>
          <Text style={styles.itemName} numberOfLines={2}>
            {item.name}
          </Text>
          
          {item.description ? (
            <Text style={{ fontSize: 12, lineHeight: 18, color: colors.textMuted, marginBottom: 8 }} numberOfLines={2}>
              {item.description}
            </Text>
          ) : null}
          {hasDeal ? (
            <>
              <View style={styles.priceContainer}>
                <Text style={styles.itemPrice}>Rs {item.deal.deal_price.toFixed(0)}</Text>
                {item.deal.original_price && item.deal.original_price > item.deal.deal_price ? (
                  <Text style={styles.originalPrice}>Rs {item.deal.original_price.toFixed(0)}</Text>
                ) : null}
                {item.deal.discount ? (
                  <Text style={styles.itemDiscount}>-{item.deal.discount.toFixed(0)}%</Text>
                ) : null}
              </View>
              <Text style={styles.storeText} numberOfLines={1}>
                {item.deal.retailer_name || item.deal.supermarket_name || 'Unknown retailer'}
              </Text>
              {dealStatus ? (
                <View
                  style={[
                    styles.dealStatusBadge,
                    dealStatus.isExpired ? styles.dealStatusBadgeExpired : styles.dealStatusBadgeActive,
                  ]}>
                  <Ionicons
                    name={dealStatus.isExpired ? 'time-outline' : 'calendar-outline'}
                    size={12}
                    color={dealStatus.isExpired ? colors.danger : colors.info}
                  />
                  <Text
                    style={[
                      styles.dealStatusText,
                      dealStatus.isExpired ? styles.dealStatusTextExpired : styles.dealStatusTextActive,
                    ]}>
                    {dealStatus.label}
                  </Text>
                </View>
              ) : null}
            </>
          ) : (
            <Text style={styles.noDealText}>No current deal available</Text>
          )}
        </View>
        <Pressable style={styles.removeButton} onPress={() => removeFromFavourites(item.product_id)}>
          <Ionicons name="heart" size={24} color="#ff3366" />
        </Pressable>
      </View>
    );
  };

  return (
    <View style={styles.screen}>
      <View style={styles.topGlow} />
      <View style={styles.secondaryGlow} />
      <FlatList
        data={favouriteItems}
        keyExtractor={(item) => String(item.product_id)}
        renderItem={renderFavouriteItem}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <>
            <View style={styles.heroCard}>
              <Text style={styles.eyebrow}>Saved products</Text>
              <Text style={styles.heading}>Your Favourites</Text>
              <Text style={styles.subtitle}>Keep an eye on products you care about and quickly return to their latest deals.</Text>
            </View>
          </>
        }
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Ionicons name="heart-outline" size={80} color={colors.textMuted} />
            <Text style={styles.emptyTitle}>No favourites yet</Text>
            <Text style={styles.emptySubtitle}>Tap the heart icon on products to save them here</Text>
          </View>
        }
      />
    </View>
  );
}

function getDealStatus(endDate?: string | null) {
  if (!endDate) return null;

  const parsedEndDate = new Date(endDate);
  if (Number.isNaN(parsedEndDate.getTime())) {
    return null;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  parsedEndDate.setHours(0, 0, 0, 0);

  const formattedDate = parsedEndDate.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });

  if (parsedEndDate < today) {
    return {
      isExpired: true,
      label: `Ended ${formattedDate}`,
    };
  }

  return {
    isExpired: false,
    label: `Ends ${formattedDate}`,
  };
}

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

const createStyles = (colors: typeof Colors.light) => StyleSheet.create({
  screen: {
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
    backgroundColor: '#c7e7df',
    opacity: 0.8,
  },
  secondaryGlow: {
    position: 'absolute',
    top: 120,
    right: -70,
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: '#f2d7bf',
    opacity: 0.55,
  },
  heroCard: {
    backgroundColor: colors.cardBackground,
    borderRadius: 28,
    paddingHorizontal: 22,
    paddingVertical: 24,
    marginTop: 28,
    marginHorizontal: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: '#0f766e',
    marginBottom: 8,
  },
  heading: {
    fontSize: 30,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.textSecondary,
  },
  listContent: {
    paddingBottom: 32,
  },
  listItem: {
    backgroundColor: colors.cardBackground,
    borderRadius: 22,
    padding: 14,
    marginHorizontal: 16,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.cardBorder,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 2,
  },
  itemImage: {
    width: 84,
    height: 84,
    borderRadius: 14,
    backgroundColor: colors.surface,
  },
  itemInfo: {
    flex: 1,
    marginLeft: 12,
  },
  itemName: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 4,
  },
  itemBrand: {
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: 8,
  },
  priceContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  itemPrice: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  originalPrice: {
    marginLeft: 8,
    fontSize: 13,
    color: colors.textMuted,
    textDecorationLine: 'line-through',
  },
  itemDiscount: {
    marginLeft: 8,
    color: '#ff3366',
    fontWeight: '700',
    fontSize: 12,
  },
  storeText: {
    marginTop: 6,
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  dealStatusBadge: {
    marginTop: 8,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  dealStatusBadgeActive: {
    backgroundColor: colors.info + '12',
    borderColor: colors.info + '24',
  },
  dealStatusBadgeExpired: {
    backgroundColor: colors.danger + '12',
    borderColor: colors.danger + '24',
  },
  dealStatusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  dealStatusTextActive: {
    color: colors.info,
  },
  dealStatusTextExpired: {
    color: colors.danger,
  },
  noDealText: {
    fontSize: 12,
    color: colors.textMuted,
  },
  removeButton: {
    padding: 8,
    backgroundColor: colors.card,
    borderRadius: 999,
  },
  emptyState: {
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: 80,
    paddingHorizontal: 32,
  },
  emptyTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 16,
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: 'center',
  },
});






