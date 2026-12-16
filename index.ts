import { registerRootComponent } from 'expo';
import { App, defineBackgroundGmailSyncTask } from './src/ui';

defineBackgroundGmailSyncTask();
registerRootComponent(App);
