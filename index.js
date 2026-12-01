// App entry. Registers Callwala's background job (run by the native job service when a
// scheduled call is due, even with the app closed), then starts the normal Expo Router app.
import { AppRegistry, Platform } from 'react-native';
import { runHeadlessJobs } from './src/lib/jobs';
import 'expo-router/entry';

if (Platform.OS === 'android') AppRegistry.registerHeadlessTask('CallwalaJobs', () => runHeadlessJobs);
