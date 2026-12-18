module.exports = {
  preset: '@react-native/jest-preset',
  // lucide-react-native chỉ phát hành ESM (.mjs): biên dịch qua babel khi chạy test (transform được gộp với preset).
  transform: { '^.+\\.mjs$': 'babel-jest' },
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|lucide-react-native|react-native-svg|@react-navigation)/)',
  ],
};
