TASK-1: add per-tenant rate limiting to the public API

Right now a single tenant can exhaust the shared quota. Limits should be
per-tenant, configurable, and observable.
