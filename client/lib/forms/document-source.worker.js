import { fetchVerifiedDocument } from './document-template'

self.onmessage = ({ data }) => {
  fetchVerifiedDocument(data).then(bytes => {
    self.postMessage({ bytes }, [bytes.buffer])
  }).catch(error => {
    self.postMessage({ error: error?.code === 'hash_mismatch' ? 'hash_mismatch' : 'load_failed' })
  })
}
