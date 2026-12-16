/// <reference types="vite/client" />
import type { SessionUser } from '#lib/server/sessions';

declare global {
  namespace App {
    interface Error {
      message: string;
      id?: string;
    }
    interface Locals {
      user: SessionUser | null;
      requestId: string;
    }
  }
}

export {};
