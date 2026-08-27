export const GLOBAL_ANIMATION_DURATION = 300;
// import { trigger, transition, style, animate, AnimationTriggerMetadata, state } from '@angular/animations';
// const isRTL = localStorage.getItem('lang') == 'ar'
// // Common settings
// const DURATION = '300ms';
// const EASING = 'ease';

// // Height Reveal
// export const hReveal = trigger('hReveal', [
//   transition(':enter', [
//     style({ height: '0' }),
//     animate(`${DURATION} ${EASING}`, style({ height: '*' })),
//   ]),
//   transition(':leave', [
//     style({ height: '*' }),
//     animate(`${DURATION} ${EASING}`, style({ height: '0' })),
//   ]),
// ]);
// export const dropDownAnimation: AnimationTriggerMetadata = trigger('dropDownAnimation', [
//   state(
//     'bottom',
//     style({
//       opacity: 1,
//       transform: 'scaleY(1)',
//       transformOrigin: '0% 0%'
//     })
//   ),
//   transition('void => bottom', [
//     style({
//       opacity: 0,
//       transform: 'scaleY(0)',
//       transformOrigin: '0% 0%'
//     }),
//     animate('150ms cubic-bezier(0.25, 0.8, 0.25, 1)')
//   ]),
//   state(
//     'top',
//     style({
//       opacity: 1,
//       transform: 'scaleY(1)',
//       transformOrigin: '0% 100%'
//     })
//   ),
//   transition('void => top', [
//     style({
//       opacity: 0,
//       transform: 'scaleY(0)',
//       transformOrigin: '0% 100%'
//     }),
//     animate('150ms cubic-bezier(0.25, 0.8, 0.25, 1)')
//   ]),
//   transition('* => void', [animate('250ms 100ms linear', style({ opacity: 0 }))])
// ]);
// // Vertical Slide (Upward reveal)
// export const uReveal = trigger('uReveal', [
//   transition(':enter', [
//     style({ transform: 'translateY(30%)', opacity: 0 }),
//     animate(`${DURATION} ${EASING}`, style({ transform: 'translateY(0%)', opacity: 1 })),
//   ]),
//   transition(':leave', [
//     style({ transform: 'translateY(0%)', opacity: 1 }),
//     animate(`${DURATION} ${EASING}`, style({ transform: 'translateY(30%)', opacity: 0 })),
//   ]),
// ]);

// // Vertical Slide (Downward reveal)
// export const dReveal = trigger('dReveal', [
//   transition(':enter', [
//     style({ transform: 'translateY(-30%)', opacity: 0 }),
//     animate(`${DURATION} ${EASING}`, style({ transform: 'translateY(0%)', opacity: 1 })),
//   ]),
//   transition(':leave', [
//     style({ transform: 'translateY(0%)', opacity: 1 }),
//     animate(`${DURATION} ${EASING}`, style({ transform: 'translateY(-30%)', opacity: 0 })),
//   ]),
// ]);

// // Scale Reveal
// export const sReveal = trigger('sReveal', [
//   transition(':enter', [
//     style({ transform: 'scale(0)', opacity: 0 }),
//     animate(`${DURATION} ${EASING}`, style({ transform: 'scale(1)', opacity: 1 })),
//   ]),
//   transition(':leave', [
//     style({ transform: 'scale(1)', opacity: 1 }),
//     animate(`${DURATION} ${EASING}`, style({ transform: 'scale(0)', opacity: 0 })),
//   ]),
// ]);

// // Horizontal Slide (from left)
// export const rReveal = trigger('rReveal', [
//   transition(':enter', [
//     style({ transform: 'translateX(-30%)', opacity: 0 }),
//     animate(`${DURATION} ${EASING}`, style({ transform: 'translateX(0%)', opacity: 1 })),
//   ]),
//   transition(':leave', [
//     style({ transform: 'translateX(0%)', opacity: 1 }),
//     animate(`${DURATION} ${EASING}`, style({ transform: 'translateX(-30%)', opacity: 0 })),
//   ]),
// ]);

// // Opacity-only fade
// export const fadeInOut = trigger('fadeInOut', [
//   transition(':enter', [
//     style({ opacity: 0 }),
//     animate(`${DURATION} ${EASING}`, style({ opacity: 1 })),
//   ]),
//   transition(':leave', [
//     style({ opacity: 1 }),
//     animate(`${DURATION} ${EASING}`, style({ opacity: 0 })),
//   ]),
// ]);
// const slideYActive = { transform: 'translateY(0)', opacity: 1 }
// const slideYInactive = { transform: 'translateY(100%)', opacity: 0 }
// const slideXActive = { transform: 'translateX(0)', opacity: 1 }
// const slideXInactiveEn = { transform: 'translateX(100%)', opacity: 1 }
// const slideXInactiveAr = { transform: 'translateX(-100%)', opacity: 1 }
// // Multi-directional slide
// export const slideIn = trigger('slideIn', [
//   transition('void => bottom', [
//     style(slideYInactive),
//     animate(`${DURATION} ${EASING}`, style(slideYActive)),
//   ]),
//   transition('bottom =>  void', [
//     style(slideYActive),
//     animate(`${DURATION} ${EASING}`, style(slideYInactive)),
//   ]),

//   transition('void => end', [
//     style(isRTL ? slideXInactiveAr : slideXInactiveEn),
//     animate(`${DURATION} ${EASING}`, style(slideXActive)),
//   ]),
//   transition('end =>  void', [
//     style(slideXActive),
//     animate(`${DURATION} ${EASING}`, style(isRTL ? slideXInactiveAr : slideXInactiveEn)),
//   ]),


//   transition('void => left', [
//     style(slideXInactiveEn),
//     animate(`${DURATION} ${EASING}`, style(slideXActive)),
//   ]),
//   transition('void => right', [
//     style(slideXInactiveAr),
//     animate(`${DURATION} ${EASING}`, style(slideXActive)),
//   ]),


//   transition('* => void', [
//     animate(`${DURATION} ${EASING}`, style({ opacity: 0 })),
//   ]),
//   transition('void => *', [
//     animate(`${DURATION} ${EASING}`, style({ opacity: 0 })),
//   ]),
// ]);

// export const toastSlide = trigger('toastSlide', [
//   // Enter: from bottom
//   transition(':enter', [
//     style(slideYInactive),
//     animate(`${DURATION} ${EASING}`, style(slideYActive))
//   ]),
//   // Leave: to right
//   transition(':leave', [
//     style(  slideXActive),
//     animate(`${DURATION} ${EASING}`, style(isRTL ? slideXInactiveAr : slideXInactiveEn))
//   ])
// ]);