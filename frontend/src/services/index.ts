/**
 * Active API client entrypoint.
 * Always exports the real HTTP backend service (never mock_api) for production builds.
 */
export { api, ApiError } from './api';
