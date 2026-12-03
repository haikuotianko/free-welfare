import { reactive } from 'vue';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  hideCancel?: boolean;
}

interface ConfirmState extends ConfirmOptions {
  open: boolean;
}

export const confirmState = reactive<ConfirmState>({
  open: false,
  title: '确认',
  message: '',
  confirmText: '确定',
  cancelText: '取消',
  danger: false,
  hideCancel: false,
});

let pendingResolve: ((value: boolean) => void) | null = null;

export function askConfirm(options: ConfirmOptions): Promise<boolean> {
  pendingResolve?.(false);
  Object.assign(confirmState, {
    open: true,
    title: options.title ?? '确认',
    message: options.message,
    confirmText: options.confirmText ?? '确定',
    cancelText: options.cancelText ?? '取消',
    danger: options.danger ?? false,
    hideCancel: options.hideCancel ?? false,
  });
  return new Promise((resolve) => {
    pendingResolve = resolve;
  });
}

export function settleConfirm(value: boolean) {
  const resolve = pendingResolve;
  pendingResolve = null;
  confirmState.open = false;
  resolve?.(value);
}
