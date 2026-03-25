import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from './AuthContext';
import { trackProductEvent } from '@/lib/recommendation-events';
import { DealSnapshot, fetchBestDealsMap } from '@/utils/deal-insights';

type Product = {
  product_id: number;
  name: string;
  brand?: string;
  category?: string;
  unit?: string;
  image_url?: string;
  description?: string;
  deal?: DealSnapshot | null;
};

type ListItem = {
  item_id: number;
  product_id: number;
  quantity: number;
  is_checked: boolean;
  product?: Product;
};

type ShoppingList = {
  list_id: number;
  list_name: string;
  created_at: string;
  updated_at: string;
  item_count?: number;
  items?: ListItem[];
};

type ListContextType = {
  lists: ShoppingList[];
  currentList: ShoppingList | null;
  isLoading: boolean;
  createList: (name: string) => Promise<ShoppingList | null>;
  deleteList: (listId: number) => Promise<void>;
  renameList: (listId: number, newName: string) => Promise<void>;
  addItemToList: (listId: number, product: Product) => Promise<void>;
  removeItemFromList: (listId: number, productId: number) => Promise<void>;
  toggleItemChecked: (listId: number, itemId: number, isChecked: boolean) => Promise<void>;
  updateItemQuantity: (listId: number, itemId: number, quantity: number) => Promise<void>;
  loadListItems: (listId: number) => Promise<void>;
  isInList: (productId: number, listId?: number) => boolean;
  listItems: Product[];
  addToList: (product: Product) => Promise<void>;
  removeFromList: (productId: number) => void;
};

const ListContext = createContext<ListContextType | undefined>(undefined);

function mergeDeal(product: any, bestDeals: Map<number, DealSnapshot>) {
  const deal = bestDeals.get(Number(product?.product_id));
  return {
    product_id: product.product_id,
    name: product.name,
    brand: product.brand,
    category: product.category,
    unit: product.unit,
    image_url: product.image_url,
    description: product.description,
    deal: deal || null,
  } as Product;
}

export function ListProvider({ children }: { children: ReactNode }) {
  const [lists, setLists] = useState<ShoppingList[]>([]);
  const [currentList, setCurrentList] = useState<ShoppingList | null>(null);
  const [listMembership, setListMembership] = useState<Map<number, Set<number>>>(new Map());
  const [isLoading, setIsLoading] = useState(true);
  const { user } = useAuth();

  const buildMembershipMap = (rawLists: any[]) => {
    const nextMap = new Map<number, Set<number>>();
    rawLists.forEach((list: any) => {
      const productIds = new Set<number>(
        (list.list_items || [])
          .map((item: any) => Number(item.product_id))
          .filter((productId: number) => Number.isFinite(productId))
      );
      nextMap.set(Number(list.list_id), productIds);
    });
    return nextMap;
  };

  useEffect(() => {
    if (user) {
      loadLists();
    } else {
      setLists([]);
      setCurrentList(null);
      setListMembership(new Map());
      setIsLoading(false);
    }
  }, [user]);

  const loadLists = async () => {
    if (!user) return;

    try {
      setIsLoading(true);
      const { data, error } = await supabase
        .from('shopping_lists')
        .select(`
          list_id,
          list_name,
          created_at,
          updated_at,
          list_items (product_id)
        `)
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (error) throw error;

      const listsWithCount =
        data?.map((list: any) => ({
          list_id: list.list_id,
          list_name: list.list_name,
          created_at: list.created_at,
          updated_at: list.updated_at,
          item_count: list.list_items?.length || 0,
        })) || [];

      setLists(listsWithCount);
      setListMembership(buildMembershipMap(data || []));
    } catch (error) {
      console.error('Error loading lists:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const createList = async (name: string): Promise<ShoppingList | null> => {
    if (!user) {
      console.warn('User not logged in');
      return null;
    }

    try {
      const { data, error } = await supabase
        .from('shopping_lists')
        .insert({
          user_id: user.id,
          list_name: name,
        })
        .select()
        .single();

      if (error) throw error;

      const newList: ShoppingList = {
        list_id: data.list_id,
        list_name: data.list_name,
        created_at: data.created_at,
        updated_at: data.updated_at,
        item_count: 0,
      };

      setLists((prev) => [newList, ...prev]);
      setListMembership((prev) => {
        const next = new Map(prev);
        next.set(newList.list_id, new Set());
        return next;
      });
      return newList;
    } catch (error) {
      console.error('Error creating list:', error);
      return null;
    }
  };

  const deleteList = async (listId: number) => {
    if (!user) {
      console.warn('User not logged in');
      return;
    }

    const listToDelete = lists.find((l) => l.list_id === listId);
    setLists((prev) => prev.filter((l) => l.list_id !== listId));
    setCurrentList((prev) => (prev?.list_id === listId ? null : prev));
    setListMembership((prev) => {
      const next = new Map(prev);
      next.delete(listId);
      return next;
    });

    try {
      const { error } = await supabase
        .from('shopping_lists')
        .delete()
        .eq('list_id', listId)
        .eq('user_id', user.id);

      if (error) {
        if (listToDelete) {
          setLists((prev) => [...prev, listToDelete]);
        }
        if (listToDelete) {
          setCurrentList((prev) => (prev ? prev : { ...listToDelete }));
          setListMembership((prev) => {
            const next = new Map(prev);
            next.set(listToDelete.list_id, new Set());
            return next;
          });
        }
        throw error;
      }
    } catch (error) {
      console.error('Error deleting list:', error);
    }
  };

  const renameList = async (listId: number, newName: string) => {
    if (!user) return;

    const oldList = lists.find((l) => l.list_id === listId);
    setLists((prev) => prev.map((l) => (l.list_id === listId ? { ...l, list_name: newName } : l)));

    try {
      const { error } = await supabase
        .from('shopping_lists')
        .update({ list_name: newName })
        .eq('list_id', listId)
        .eq('user_id', user.id);

      if (error) {
        if (oldList) {
          setLists((prev) => prev.map((l) => (l.list_id === listId ? oldList : l)));
        }
        throw error;
      }
    } catch (error) {
      console.error('Error renaming list:', error);
    }
  };

  const loadListItems = async (listId: number) => {
    if (!user) return;

    try {
      const { data, error } = await supabase
        .from('list_items')
        .select(`
          item_id,
          product_id,
          quantity,
          is_checked,
          products (
            product_id,
            name,
            brand,
            category,
            unit,
            image_url,
            description
          )
        `)
        .eq('list_id', listId);

      if (error) throw error;

      const rawItems = (data || []) as any[];
      const bestDeals = await fetchBestDealsMap(rawItems.map((item) => Number(item.product_id)).filter(Boolean));

      const items: ListItem[] = rawItems.map((item: any) => ({
        item_id: item.item_id,
        product_id: item.product_id,
        quantity: item.quantity,
        is_checked: item.is_checked,
        product: item.products ? mergeDeal(item.products, bestDeals) : undefined,
      }));

      setListMembership((prev) => {
        const next = new Map(prev);
        next.set(
          listId,
          new Set(items.map((item) => Number(item.product_id)).filter((productId) => Number.isFinite(productId)))
        );
        return next;
      });

      setCurrentList((prev) => {
        const baseList = prev?.list_id === listId ? prev : lists.find((l) => l.list_id === listId);

        if (baseList) {
          return { ...baseList, items };
        }

        return {
          list_id: listId,
          list_name: 'My List',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          item_count: items.length,
          items,
        };
      });
    } catch (error) {
      console.error('Error loading list items:', error);
    }
  };

  const addItemToList = async (listId: number, product: Product) => {
    if (!user) {
      console.warn('User not logged in');
      return;
    }

    try {
      const { error } = await supabase
        .from('list_items')
        .insert({
          list_id: listId,
          product_id: product.product_id,
          quantity: 1,
        });

      if (error) throw error;

      await trackProductEvent(user.id, product.product_id, 'add_list');

      setLists((prev) =>
        prev.map((l) =>
          l.list_id === listId ? { ...l, item_count: (l.item_count || 0) + 1 } : l
        )
      );
      setListMembership((prev) => {
        const next = new Map(prev);
        const currentProducts = new Set(next.get(listId) || []);
        currentProducts.add(Number(product.product_id));
        next.set(listId, currentProducts);
        return next;
      });

      if (currentList?.list_id === listId) {
        await loadListItems(listId);
      }
    } catch (error) {
      console.error('Error adding item to list:', error);
    }
  };

  const removeItemFromList = async (listId: number, productId: number) => {
    if (!user) {
      console.warn('User not logged in');
      return;
    }

    try {
      const { error } = await supabase
        .from('list_items')
        .delete()
        .eq('list_id', listId)
        .eq('product_id', productId);

      if (error) throw error;

      setLists((prev) =>
        prev.map((l) =>
          l.list_id === listId ? { ...l, item_count: Math.max((l.item_count || 0) - 1, 0) } : l
        )
      );
      setListMembership((prev) => {
        const next = new Map(prev);
        const currentProducts = new Set(next.get(listId) || []);
        currentProducts.delete(Number(productId));
        next.set(listId, currentProducts);
        return next;
      });

      if (currentList?.list_id === listId) {
        await loadListItems(listId);
      }
    } catch (error) {
      console.error('Error removing item from list:', error);
    }
  };

  const toggleItemChecked = async (listId: number, itemId: number, isChecked: boolean) => {
    if (!user) return;

    try {
      const { error } = await supabase
        .from('list_items')
        .update({ is_checked: isChecked })
        .eq('item_id', itemId);

      if (error) throw error;

      if (currentList?.list_id === listId && currentList.items) {
        setCurrentList({
          ...currentList,
          items: currentList.items.map((item) =>
            item.item_id === itemId ? { ...item, is_checked: isChecked } : item
          ),
        });
      }
    } catch (error) {
      console.error('Error toggling item:', error);
    }
  };

  const updateItemQuantity = async (listId: number, itemId: number, quantity: number) => {
    if (!user) return;

    const nextQuantity = Math.max(1, quantity);

    try {
      const { error } = await supabase
        .from('list_items')
        .update({ quantity: nextQuantity })
        .eq('item_id', itemId);

      if (error) throw error;

      if (currentList?.list_id === listId && currentList.items) {
        setCurrentList({
          ...currentList,
          items: currentList.items.map((item) =>
            item.item_id === itemId ? { ...item, quantity: nextQuantity } : item
          ),
        });
      }
    } catch (error) {
      console.error('Error updating quantity:', error);
    }
  };
  const isInList = (productId: number, listId?: number) => {
    if (listId) {
      return listMembership.get(listId)?.has(productId) || false;
    }

    for (const productIds of listMembership.values()) {
      if (productIds.has(productId)) {
        return true;
      }
    }

    return false;
  };

  const listItems: Product[] = currentList?.items?.map((item) => item.product as Product).filter(Boolean) || [];

  const addToList = async (product: Product) => {
    let defaultList: ShoppingList | null = lists[0] || null;

    if (!defaultList) {
      defaultList = await createList('My List');
    }

    if (defaultList) {
      await addItemToList(defaultList.list_id, product);
    }
  };

  const removeFromList = (productId: number) => {
    const defaultList = lists[0];
    if (defaultList) {
      removeItemFromList(defaultList.list_id, productId);
    }
  };

  return (
    <ListContext.Provider
      value={{
        lists,
        currentList,
        isLoading,
        createList,
        deleteList,
        renameList,
        addItemToList,
        removeItemFromList,
        toggleItemChecked,
        updateItemQuantity,
        loadListItems,
        isInList,
        listItems,
        addToList,
        removeFromList,
      }}
    >
      {children}
    </ListContext.Provider>
  );
}

export function useList() {
  const context = useContext(ListContext);
  if (!context) {
    throw new Error('useList must be used within a ListProvider');
  }
  return context;
}







