'use server';
import { redirect } from 'next/navigation';
import { deleteAttachment } from '@/lib/attachments';
import { requireAdmin } from '@/lib/session';
import { str } from './form';

export async function deleteAttachmentAction(form: FormData) {
  await requireAdmin();
  deleteAttachment(str(form, 'name'));
  redirect('/tai-lieu');
}
