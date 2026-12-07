import * as Dialog from '@radix-ui/react-dialog';
import { X, Inbox } from 'lucide-react';
import { type ReactNode } from 'react';
export function Modal({title,description,onClose,children}:{title:string;description:string;onClose:()=>void;children:ReactNode}) {
  return <Dialog.Root open onOpenChange={open=>{if (!open) onClose();}}>
    <Dialog.Portal><Dialog.Overlay className="overlay"/><Dialog.Content className="modal">
      <div className="modal-heading"><Dialog.Title>{title}</Dialog.Title><Dialog.Close className="icon-button" aria-label="Close"><X size={19}/></Dialog.Close></div>
      <Dialog.Description className="muted">{description}</Dialog.Description>{children}
    </Dialog.Content></Dialog.Portal>
  </Dialog.Root>;
}
export function Empty({title,detail,children}:{title:string;detail:string;children?:ReactNode}) {
  return <div className="empty"><span className="empty-icon"><Inbox size={24}/></span><strong>{title}</strong><p>{detail}</p>{children}</div>;
}
export const ErrorBox = ({message}:{message:string}) => <p role="alert" className="error">{message}</p>;
export const Loading = () => <div role="status" aria-label="Loading" className="skeleton"/>;

export function PageTitle({title,detail}:{title:string;detail:string}) {
  return <header className="page-title"><h1>{title}</h1><p>{detail}</p></header>;
}
