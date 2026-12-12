import { z } from 'zod'
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, isStrongPassword, passwordRequirement } from '../../shared/password-policy'

// Server-side wrapper. The shared policy stays dependency-free so the browser
// bundle does not have to ship a validation runtime for the login screen.
export const strongPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH)
  .max(PASSWORD_MAX_LENGTH)
  .refine(isStrongPassword, passwordRequirement)
