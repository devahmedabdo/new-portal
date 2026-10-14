import { Routes } from '@angular/router';

import { Shell } from './core/layout/shell';

/**
 * Five screens behind a bottom bar, all lazy: today's food, the food list,
 * the exercise library, the report over a period, and the profile the
 * targets come from.
 */
export const routes: Routes = [
  {
    path: '',
    component: Shell,
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () => import('./modules/today/today-page').then((m) => m.TodayPage),
      },
      {
        path: 'foods',
        loadComponent: () => import('./modules/foods/foods-page').then((m) => m.FoodsPage),
      },
      {
        path: 'exercises',
        loadComponent: () => import('./modules/exercises/exercises-page').then((m) => m.ExercisesPage),
      },
      {
        // Before :id, which would otherwise take "plan" for an exercise.
        path: 'exercises/plan',
        loadComponent: () => import('./modules/plan/plan-page').then((m) => m.PlanPage),
      },
      {
        path: 'exercises/:id',
        loadComponent: () =>
          import('./modules/exercises/exercise-detail-page').then((m) => m.ExerciseDetailPage),
      },
      {
        path: 'report',
        loadComponent: () => import('./modules/report/report-page').then((m) => m.ReportPage),
      },
      {
        path: 'profile',
        loadComponent: () => import('./modules/profile/profile-page').then((m) => m.ProfilePage),
      },
      { path: '**', redirectTo: '' },
    ],
  },
];
