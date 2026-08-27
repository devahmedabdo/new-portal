import { Component } from '@angular/core';
import { NgStyle } from '@angular/common';
import { LangPipe, Icon, Popup, MenuItem, Selection } from '@space-ui/ui';

@Component({
  selector: 'merchant',
  imports: [LangPipe, Icon, Popup, MenuItem, NgStyle, Selection],
  templateUrl: './merchant.html',
  styleUrl: './merchant.scss',
})
export class Merchant {
  letterHexColors: { [key: string]: { bg: string; text: string } } = {
    A: { bg: '#FEE2E2', text: '#B91C1C' }, // Red
    B: { bg: '#FFEDD5', text: '#C2410C' }, // Orange
    C: { bg: '#FEF9C3', text: '#A16207' }, // Yellow
    D: { bg: '#FCE7F3', text: '#BE185D' }, // Pink
    E: { bg: '#EDE9FE', text: '#6D28D9' }, // Violet
    F: { bg: '#E0E7FF', text: '#4338CA' }, // Indigo
    G: { bg: '#DBEAFE', text: '#1D4ED8' }, // Blue
    H: { bg: '#DCFCE7', text: '#15803D' }, // Green
    I: { bg: '#CCFBF1', text: '#0F766E' }, // Teal
    J: { bg: '#ECFCCB', text: '#3F6212' }, // Lime
    K: { bg: '#FEF3C7', text: '#92400E' }, // Amber
    L: { bg: '#FFE4E6', text: '#BE123C' }, // Rose
    M: { bg: '#F3E8FF', text: '#9333EA' }, // Violet
    N: { bg: '#FCE7F3', text: '#BE185D' }, // Pink (same as D)
    O: { bg: '#FFEDD5', text: '#C2410C' }, // Orange (same as B)
    P: { bg: '#FEF9C3', text: '#A16207' }, // Yellow (same as C)
    Q: { bg: '#ECFCCB', text: '#3F6212' }, // Lime (same as J)
    R: { bg: '#FEE2E2', text: '#B91C1C' }, // Red (same as A)
    S: { bg: '#D1FAE5', text: '#047857' }, // Green (used in your image for "safa")
    T: { bg: '#CCFBF1', text: '#0F766E' }, // Teal (same as I)
    U: { bg: '#DBEAFE', text: '#1D4ED8' }, // Blue (same as G)
    V: { bg: '#E0E7FF', text: '#4338CA' }, // Indigo (same as F)
    W: { bg: '#EDE9FE', text: '#6D28D9' }, // Violet (same as E)
    X: { bg: '#FCE7F3', text: '#BE185D' }, // Pink (same as D)
    Y: { bg: '#FFEDD5', text: '#C2410C' }, // Orange (same as B)
    Z: { bg: '#D1FAE5', text: '#047857' }, // Green (same as S)
  };
  merchants: any[] = ['jexa', 'sandbox', 'lyali', 'mamdouh', 'Ajexa'];
}
