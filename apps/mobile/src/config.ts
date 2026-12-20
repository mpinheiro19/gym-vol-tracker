// Expo inlines EXPO_PUBLIC_* at bundle time; it must be read with this exact static access.
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
