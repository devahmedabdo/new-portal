import { AppEnvironment } from './environment.type';

export const environment: AppEnvironment = {
  production: true,
  apiUrl: 'https://portal.retm.sa/api/',
  pusher: {
    key: 'f83b946774babd820f03',
    cluster: 'eu',
  },
};
