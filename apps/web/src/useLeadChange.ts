import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

export function useLeadChange<T>(operation:(data:T)=>Promise<unknown>,message:string,onSuccess?:()=>void) {
  const cache = useQueryClient();
  return useMutation({mutationFn:operation,onSuccess:async()=>{
    await Promise.all([cache.invalidateQueries({queryKey:['leads']}),cache.invalidateQueries({queryKey:['dashboard']})]);
    toast.success(message);
    onSuccess?.();
  },onError:error=>toast.error(error.message)});
}
