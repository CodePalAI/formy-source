# Changelog

## 0.1.0

First release.

- **New Submission** trigger: starts a flow when a Formy form receives a new submission.
  Subscribes through Formy's API when the flow is published and unsubscribes when it is turned
  off. Adds `answers`, the submission's answers keyed by field name. Testing the trigger loads the
  form's latest submission.
- Actions: **List Workspaces**, **List Forms**, **Get Form Fields**, **Create Signing Request**
  (with a prefilled-answer input per field of the form) and **Custom API Call**.
- Connection: a Formy personal access token, checked against `/external/validate`.
