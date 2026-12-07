// HEAD gets the same status and headers as GET. h3 sends a request only to a
// handler registered for its own method, so without this file HEAD answers 404.
export { default } from './openapi.yaml.get.js'
