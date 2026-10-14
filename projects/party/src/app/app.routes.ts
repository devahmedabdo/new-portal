import { Routes } from '@angular/router';

import { Shell } from './core/layout/shell';

/**
 * Three screens: open or join a room, the room itself, and finding a video in
 * a web page. The room reads its code from the URL, so a link to it is an
 * invitation.
 */
export const routes: Routes = [
  {
    path: '',
    component: Shell,
    children: [
      { path: '', loadComponent: () => import('./home/home-page').then((m) => m.HomePage) },
      { path: 'room/:code', loadComponent: () => import('./room/room-page').then((m) => m.RoomPage) },
      { path: 'find', loadComponent: () => import('./find/find-page').then((m) => m.FindPage) },
    ],
  },
  { path: '**', redirectTo: '' },
];
