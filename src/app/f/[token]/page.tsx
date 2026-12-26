import type { Metadata } from 'next';
import { cache } from 'react';
import { prisma } from '@/lib/db';
import { FormView } from '@/components/FormView';
import type { FormField } from '@/lib/forms-shared';

type Props = { params: Promise<{ token: string }> };
const load = cache((token: string) => prisma.form.findUnique({ where: { token }, select: { title: true, description: true, thankYou: true, fields: true, closedAt: true } }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const f = await load((await params).token);
  return { title: { absolute: f?.title ?? 'Form' }, robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

/** Public sign-up form. Never shows the client or campaign it belongs to. */
export default async function PublicFormPage({ params }: Props) {
  const { token } = await params;
  const f = await load(token);
  return (
    <div className="portal">
      <main className="ff-page">
        {!f || f.closedAt ? (
          <div className="card ff-card">
            <h1 className="ff-title">{f ? f.title : 'Form not found'}</h1>
            <p className="ff-text">{f ? 'This form is no longer taking answers.' : 'Check the link, or ask the person who sent it for a new one.'}</p>
          </div>
        ) : <FormView token={token} title={f.title} description={f.description} thankYou={f.thankYou} fields={f.fields as unknown as FormField[]} />}
      </main>
    </div>
  );
}
