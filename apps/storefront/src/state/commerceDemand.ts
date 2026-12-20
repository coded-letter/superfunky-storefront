import { createContext, useCallback, useContext, useEffect, useState } from "react";

export const CommerceDemandContext = createContext<(() => () => void) | null>(null);

export function useCommerceDemand() {
  const [consumers, setConsumers] = useState(0);
  const requestCatalog = useCallback(() => {
    setConsumers((count) => count + 1);
    return () => setConsumers((count) => count - 1);
  }, []);
  return { consumers, requestCatalog };
}

export function useRequestCommerce(requested: boolean) {
  const requestCatalog = useContext(CommerceDemandContext);
  useEffect(() => requested && requestCatalog ? requestCatalog() : undefined, [requested, requestCatalog]);
}
