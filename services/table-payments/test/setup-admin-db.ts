import { afterAll } from 'vitest';
import { closeAdminDb } from './admin-db.js';

afterAll(closeAdminDb);
