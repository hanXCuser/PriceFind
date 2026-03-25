import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { DealWithProduct } from '@/utils/deals-grouping';
import { useTheme } from '@/contexts/ThemeContext';
import { Colors } from '@/constants/theme';
import { useEffect, useMemo, useState } from 'react';

interface DealCardProps {
  deal: DealWithProduct;
  onPress: () => void;
  onAddToList?: () => void;
  onToggleFavourite?: () => void;
  isInList?: boolean;
  isFavourite?: boolean;
}

export default function DealCard({
  deal,
  onPress,
  onAddToList,
  onToggleFavourite,
  isInList = false,
  isFavourite = false,
}: DealCardProps) {
  const { colorScheme } = useTheme();
  const colors = Colors[colorScheme];
  const styles = useMemo(() => createStyles(colors), [colors]);

  const product = useMemo(() => getProductRecord(deal.products), [deal.products]);
  const productName = product?.name || deal.title || 'Unknown Product';
  const imageUri = useMemo(() => normalizeImageUrl(product?.image_url), [product?.image_url]);
  const [imageLoadFailed, setImageLoadFailed] = useState(false);

  useEffect(() => {
    setImageLoadFailed(false);
  }, [imageUri]);

  const hasImage = Boolean(imageUri) && !imageLoadFailed;
  const dealPrice =
    typeof deal.deal_price === 'number' && Number.isFinite(deal.deal_price)
      ? deal.deal_price
      : null;
  const originalPrice =
    typeof deal.original_price === 'number' && Number.isFinite(deal.original_price)
      ? deal.original_price
      : null;

  // Calculate discount percentage if not provided
  const discountPercent =
    deal.discount ||
    (originalPrice && dealPrice !== null
      ? Math.round(((originalPrice - dealPrice) / originalPrice) * 100)
      : 0);
  const savingsAmount =
    originalPrice !== null && dealPrice !== null && originalPrice > dealPrice
      ? originalPrice - dealPrice
      : null;
  const retailerName = deal.retailers?.name?.trim() || null;
  const dealEndLabel = useMemo(() => {
    if (!deal.end_date) {
      return null;
    }

    const parsedEndDate = new Date(deal.end_date);
    if (Number.isNaN(parsedEndDate.getTime())) {
      return null;
    }

    const formattedEndDate = parsedEndDate.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });

    return `Ends ${formattedEndDate}`;
  }, [deal.end_date]);
  const dealEndDateOnly = useMemo(() => {
    if (!deal.end_date) {
      return null;
    }

    const parsedEndDate = new Date(deal.end_date);
    if (Number.isNaN(parsedEndDate.getTime())) {
      return null;
    }

    return parsedEndDate.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });
  }, [deal.end_date]);

  return (
    <Pressable style={styles.card} onPress={onPress}>
      {/* Image */}
      {hasImage ? (
        <Image
          source={{ uri: imageUri! }}
          style={styles.image}
          contentFit="cover"
          transition={200}
          onError={() => setImageLoadFailed(true)}
        />
      ) : (
        <View style={styles.placeholderContainer}>
          <Text style={styles.placeholderText}>
            {productName.substring(0, 2).toUpperCase()}
          </Text>
        </View>
      )}

      {/* Discount Badge */}
      {discountPercent > 0 && (
        <View style={styles.discountBadge}>
          <Text style={styles.discountText}>-{discountPercent}%</Text>
        </View>
      )}

      {/* Favorite Icon */}
      {onToggleFavourite && (
        <Pressable
          style={styles.favouriteButton}
          onPress={(e) => {
            e.stopPropagation();
            onToggleFavourite();
          }}
          hitSlop={10}
        >
          <Ionicons
            name={isFavourite ? 'heart' : 'heart-outline'}
            size={20}
            color={isFavourite ? colors.danger : colors.background}
          />
        </Pressable>
      )}

      {/* Content */}
      <View style={styles.content}>
        {/* Product Name */}
        <Text style={styles.title} numberOfLines={2}>
          {productName}
        </Text>

        {/* Brand */}
        {product?.brand && (
          <Text style={styles.brand} numberOfLines={1}>
            {product.brand}
          </Text>
        )}

        {/* Price Section */}
        <View style={styles.priceContainer}>
          <View style={styles.priceRow}>
            <Text style={styles.price}>
              {dealPrice !== null ? `Rs ${dealPrice.toFixed(0)}` : 'Price unavailable'}
            </Text>
          </View>
          {originalPrice !== null && (
            <Text style={styles.originalPrice}>Rs {originalPrice.toFixed(0)}</Text>
          )}
        </View>

        {savingsAmount !== null ? (
          <View style={styles.savingsBadge}>
            <Ionicons name="trending-down-outline" size={12} color="#fff" />
            <Text style={styles.savingsText}>Save Rs {Math.round(savingsAmount)}</Text>
          </View>
        ) : null}

        {/* Retailer */}
        {retailerName ? (
          <View style={[styles.retailerBadge, styles.retailerNameBadge]}>
            <Text style={styles.retailerText} numberOfLines={1}>
              {retailerName}
            </Text>
          </View>
        ) : null}

        {dealEndLabel ? (
          <View style={styles.expiryRow}>
            <View style={styles.expiryAccent} />
            <View style={[styles.retailerBadge, styles.retailerDateBadge]}>
              <View style={styles.expiryHeaderRow}>
                <Ionicons name="time-outline" size={12} color={colors.info} />
                <Text style={styles.expiryLabel}>Deal Ends</Text>
              </View>
              <Text style={styles.retailerDateText}>{dealEndDateOnly || dealEndLabel}</Text>
            </View>
          </View>
        ) : null}

        {/* Add to List Button */}
        {onAddToList && (
          <Pressable
            style={[styles.addButton, isInList && styles.addButtonActive]}
            onPress={(e) => {
              e.stopPropagation();
              onAddToList();
            }}
          >
            <Ionicons
              name={isInList ? 'checkmark' : 'add'}
              size={14}
              color={isInList ? '#10b981' : '#fff'}
            />
            <Text style={[styles.addButtonText, isInList && styles.addButtonTextActive]}>
              {isInList ? 'Added' : 'Add'}
            </Text>
          </Pressable>
        )}
      </View>
    </Pressable>
  );
}

const createStyles = (colors: typeof Colors.light) => StyleSheet.create({
  card: {
    width: 170,
    backgroundColor: colors.card,
    borderRadius: 12,
    marginRight: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.cardBorder,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  image: {
    width: '100%',
    height: 140,
    backgroundColor: colors.surface,
  },
  placeholderContainer: {
    width: '100%',
    height: 140,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  placeholderText: {
    fontSize: 32,
    fontWeight: '600',
    color: colors.placeholder,
  },
  discountBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: colors.danger,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  discountText: {
    color: colors.background,
    fontSize: 12,
    fontWeight: '700',
  },
  favouriteButton: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: colorWithAlpha(colors.text, 0.25),
    borderRadius: 16,
    padding: 6,
  },
  content: {
    padding: 12,
  },
  title: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 4,
    lineHeight: 18,
  },
  brand: {
    fontSize: 12,
    color: colors.textMuted,
    marginBottom: 6,
  },
  priceContainer: {
    marginBottom: 6,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginBottom: 2,
  },
  price: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.success,
  },
  originalPrice: {
    fontSize: 12,
    color: colors.textMuted,
    textDecorationLine: 'line-through',
  },
  savingsBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.success,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    marginBottom: 8,
  },
  savingsText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#fff',
  },
  retailerBadge: {
    backgroundColor: colors.surface,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    alignSelf: 'flex-start',
    marginBottom: 6,
  },
  retailerNameBadge: {
    maxWidth: '100%',
    flexShrink: 1,
  },
  expiryRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginBottom: 8,
  },
  expiryAccent: {
    width: 4,
    borderTopLeftRadius: 10,
    borderBottomLeftRadius: 10,
    backgroundColor: colors.info,
    marginRight: 0,
  },
  retailerDateBadge: {
    flex: 1,
    alignSelf: 'stretch',
    backgroundColor: colorWithAlpha(colors.info, 0.08),
    borderWidth: 1,
    borderColor: colorWithAlpha(colors.info, 0.22),
    borderTopLeftRadius: 0,
    borderBottomLeftRadius: 0,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  retailerText: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textMuted,
  },
  expiryHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 2,
  },
  expiryLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: colors.info,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  retailerDateText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.info,
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderRadius: 5,
    gap: 2,
    alignSelf: 'flex-end',
    maxWidth: 90,
  },
  addButtonActive: {
    backgroundColor: colors.success + '22',
  },
  addButtonText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.background,
  },
  addButtonTextActive: {
    color: colors.success,
  },
});

function colorWithAlpha(color: string, alpha: number) {
  if (color.startsWith('#')) {
    const hex = color.slice(1);
    const fullHex = hex.length === 3
      ? hex.split('').map((char) => char + char).join('')
      : hex;

    if (fullHex.length === 6) {
      const r = parseInt(fullHex.slice(0, 2), 16);
      const g = parseInt(fullHex.slice(2, 4), 16);
      const b = parseInt(fullHex.slice(4, 6), 16);
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }

  return color;
}

function getProductRecord(products: DealWithProduct['products']) {
  if (!products) return undefined;
  if (Array.isArray(products)) {
    return products[0];
  }
  return products;
}

function normalizeImageUrl(rawUrl?: string) {
  if (!rawUrl) return undefined;

  const cleaned = rawUrl.trim();
  if (!cleaned) return undefined;

  if (/^https?:\/\//i.test(cleaned)) {
    return cleaned;
  }

  if (cleaned.startsWith('//')) {
    return `https:${cleaned}`;
  }

  const supabaseBase = (process.env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
  if (!supabaseBase) return cleaned;

  if (cleaned.startsWith('/storage/')) {
    return `${supabaseBase}${cleaned}`;
  }

  if (cleaned.startsWith('storage/')) {
    return `${supabaseBase}/${cleaned}`;
  }

  if (cleaned.startsWith('/')) {
    return `${supabaseBase}${cleaned}`;
  }

  return `${supabaseBase}/storage/v1/object/public/${cleaned}`;
}
