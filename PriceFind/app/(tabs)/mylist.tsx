import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View, FlatList, Pressable, TextInput, Modal, Alert } from 'react-native';
import { useList } from '@/contexts/ListContext';
import { useTheme } from '@/contexts/ThemeContext';
import { Colors } from '@/constants/theme';
import { useState, useMemo } from 'react';
import { useRouter } from 'expo-router';

export default function MyListScreen() {
  const { lists, createList, deleteList, renameList, isLoading } = useList();
  const { colorScheme } = useTheme();
  const colors = Colors[colorScheme];
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [modalVisible, setModalVisible] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [editingList, setEditingList] = useState<{ id: number; name: string } | null>(null);
  const router = useRouter();

  const handleCreateList = async () => {
    if (newListName.trim()) {
      await createList(newListName.trim());
      setNewListName('');
      setModalVisible(false);
    }
  };

  const handleRenameList = async () => {
    if (editingList && newListName.trim()) {
      await renameList(editingList.id, newListName.trim());
      setNewListName('');
      setEditingList(null);
    }
  };

  const handleDeleteList = (listId: number, listName: string) => {
    Alert.alert(
      'Delete List',
      `Are you sure you want to delete "${listName}"? All items in this list will be removed.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => deleteList(listId),
        },
      ]
    );
  };

  const openEditModal = (listId: number, listName: string) => {
    setEditingList({ id: listId, name: listName });
    setNewListName(listName);
  };

  const closeModal = () => {
    setModalVisible(false);
    setEditingList(null);
    setNewListName('');
  };

  const renderList = ({ item }: { item: any }) => {
    return (
      <Pressable
        style={styles.listCard}
        onPress={() => router.push(`/list-details?listId=${item.list_id}&listName=${encodeURIComponent(item.list_name)}`)}
      >
        <View style={styles.listIcon}>
          <Ionicons name="reader-outline" size={28} color={colors.accentSecondary} />
        </View>
        <View style={styles.listInfo}>
          <Text style={styles.listName}>{item.list_name}</Text>
          <Text style={styles.itemCount}>
            {item.item_count || 0} {item.item_count === 1 ? 'item' : 'items'}
          </Text>
        </View>
        <View style={styles.listActions}>
          <Pressable
            style={styles.actionButton}
            onPress={(e) => {
              e.stopPropagation();
              openEditModal(item.list_id, item.list_name);
            }}
            hitSlop={10}
          >
            <Ionicons name="pencil" size={20} color={colors.textSecondary} />
          </Pressable>
          <Pressable
            style={styles.actionButton}
            onPress={(e) => {
              e.stopPropagation();
              handleDeleteList(item.list_id, item.list_name);
            }}
            hitSlop={10}
          >
            <Ionicons name="trash-outline" size={20} color={colors.danger} />
          </Pressable>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={styles.screen}>
      <View style={styles.topGlow} />
      <View style={styles.secondaryGlow} />
      <FlatList
        data={lists}
        keyExtractor={(item) => item.list_id.toString()}
        renderItem={renderList}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <View style={styles.heroCard}>
            <Text style={styles.eyebrow}>Shopping lists</Text>
            <View style={styles.headerRow}>
              <View style={styles.headerCopy}>
                <Text style={styles.heading}>My Lists</Text>
                <Text style={styles.subtitle}>Create lists for weekly shopping, events, and quick restocks.</Text>
              </View>
              <Pressable style={styles.createButton} onPress={() => setModalVisible(true)}>
                <Ionicons name="add" size={20} color="#fff" />
                <Text style={styles.createButtonText}>New</Text>
              </Pressable>
            </View>
          </View>
        }
        ListEmptyComponent={
          isLoading ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptySubtitle}>Loading your lists...</Text>
            </View>
          ) : (
            <View style={styles.emptyState}>
              <Ionicons name="list-outline" size={80} color={colors.textMuted} />
              <Text style={styles.emptyTitle}>No lists yet</Text>
              <Text style={styles.emptySubtitle}>Create your first shopping list to get started</Text>
              <Pressable style={styles.emptyCreateButton} onPress={() => setModalVisible(true)}>
                <Text style={styles.emptyCreateButtonText}>Create List</Text>
              </Pressable>
            </View>
          )
        }
      />

      <Modal
        visible={modalVisible || editingList !== null}
        transparent
        animationType="fade"
        onRequestClose={closeModal}
      >
        <Pressable style={styles.modalOverlay} onPress={closeModal}>
          <Pressable style={styles.modalContent} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>
              {editingList ? 'Rename List' : 'Create New List'}
            </Text>
            <TextInput
              style={styles.input}
              placeholder="List name (e.g., Weekly Shopping)"
              placeholderTextColor={colors.textMuted}
              value={newListName}
              onChangeText={setNewListName}
              autoFocus
              maxLength={100}
            />
            <View style={styles.modalButtons}>
              <Pressable style={styles.cancelButton} onPress={closeModal}>
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.saveButton, !newListName.trim() && styles.saveButtonDisabled]}
                onPress={editingList ? handleRenameList : handleCreateList}
                disabled={!newListName.trim()}
              >
                <Text style={styles.saveButtonText}>
                  {editingList ? 'Save' : 'Create'}
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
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
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  headerCopy: {
    flex: 1,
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
  createButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.accentSecondary,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
  },
  createButtonText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 14,
  },
  listContent: {
    paddingBottom: 32,
  },
  listCard: {
    backgroundColor: colors.cardBackground,
    borderRadius: 22,
    padding: 16,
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
  listIcon: {
    width: 58,
    height: 58,
    borderRadius: 16,
    backgroundColor: `${colors.accentSecondary}18`,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  listInfo: {
    flex: 1,
  },
  listName: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 4,
  },
  itemCount: {
    fontSize: 14,
    color: colors.textSecondary,
  },
  listActions: {
    flexDirection: 'row',
    gap: 8,
  },
  actionButton: {
    padding: 8,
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
    marginBottom: 24,
  },
  emptyCreateButton: {
    backgroundColor: colors.accentSecondary,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 14,
  },
  emptyCreateButtonText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 16,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(17, 17, 17, 0.35)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: colors.cardBackground,
    borderRadius: 24,
    padding: 24,
    width: '88%',
    maxWidth: 420,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  modalTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 16,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.borderColor,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 16,
    marginBottom: 20,
    color: colors.textPrimary,
    backgroundColor: colors.surface,
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 12,
  },
  cancelButton: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: colors.surface,
    alignItems: 'center',
  },
  cancelButtonText: {
    color: colors.textSecondary,
    fontWeight: '700',
    fontSize: 16,
  },
  saveButton: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: colors.accentSecondary,
    alignItems: 'center',
  },
  saveButtonDisabled: {
    backgroundColor: `${colors.accentSecondary}66`,
  },
  saveButtonText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 16,
  },
});




