import { Nt01Api } from '../shared/types';

declare global {
  interface Window {
    nt01: Nt01Api;
  }
}

export {};
