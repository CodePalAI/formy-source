import { useAuthApiProvider } from '~/composables/auth-providers/AuthApiProvider'
import { useLocalAuthProvider } from '~/composables/auth-providers/LocalAuthProvider'

export const useAuthProvider = () => {
  const config = useRuntimeConfig()
  const providerName = (config.public.authProvider || 'auth').toLowerCase()

  switch (providerName) {
    case 'auth':
      return useAuthApiProvider()
    case 'local':
      return useLocalAuthProvider()
    default:
      throw new Error(`Unsupported auth provider: ${providerName}`)
  }
}
