import { AppEnvironment } from './environment.type';

export const environment: AppEnvironment = {
  production: false,
  apiUrl: 'https://portal.retm.sa/api/',
  pusher: {
    key: 'f83b946774babd820f03',
    cluster: 'eu',
  },
};
