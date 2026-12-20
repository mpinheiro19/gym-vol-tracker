import { Redirect } from 'expo-router';

// Temporary: the profile screen replaces this once the session exists.
export default function Index() {
  return <Redirect href="/login" />;
}
