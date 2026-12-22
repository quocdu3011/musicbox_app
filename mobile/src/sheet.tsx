/* eslint-disable react-native/no-inline-styles -- primitives tính style từ token theo chủ đề lúc render; màn hình dùng primitives, không viết style tay */
import React from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { FieldOwner, useInsets, useKeyboardScroll } from './components';
import { radius, space, type as typeScale, useTheme } from './theme';

/**
 * Bảng thao tác trượt từ đáy: thay cho Alert nhiều nút. Chạm vùng tối hoặc nút Back để đóng.
 * Có KeyboardAvoidingView nên dùng được cho biểu mẫu ngắn (vd. nhập mật khẩu xác nhận).
 */
export function BottomSheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title?: string; children: React.ReactNode }) {
  const { c } = useTheme();
  const insets = useInsets();
  const keyboard = useKeyboardScroll();
  return (
    <Modal transparent visible={visible} animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Đóng" onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.scrim }} />
        <View
          accessibilityViewIsModal
          style={{
            maxHeight: '90%', backgroundColor: c.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, borderWidth: 1, borderBottomWidth: 0,
            borderColor: c.border, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.lg + insets.bottom,
          }}>
          <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border, marginBottom: space.md }} />
          {title ? <Text accessibilityRole="header" style={[typeScale.heading, { color: c.text, marginBottom: space.sm }]}>{title}</Text> : null}
          <ScrollView {...keyboard.scrollProps} style={{ flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled"><FieldOwner value={keyboard.owns}>{children}</FieldOwner></ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
