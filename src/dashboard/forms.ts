export function requiredElement<ElementType extends Element = HTMLElement>(
  selector: string, parent: ParentNode = document,
): ElementType {
  const element = parent.querySelector<ElementType>(selector);
  if (!element) throw new Error('Anzeige konnte nicht geladen werden.');
  return element;
}

export function textFields(form: FormData) {
  const fields: Record<string, string> = {};
  for (const [field, value] of form)
    if (typeof value === 'string') fields[field] = value;
  return fields;
}

export async function readAuthorizationProof(form: HTMLFormElement, broker: string | undefined) {
  const file = form.querySelector<HTMLInputElement>('[name="proofFile"]')?.files?.[0];
  if (!file) return undefined;
  if (file.size > 524288) throw Error('Die Vollmacht darf höchstens 512 KB groß sein.');
  const content = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error('Datei ist nicht lesbar.'));
    reader.onload = () => {
      const encoded = typeof reader.result === 'string' ? reader.result.split(',')[1] : undefined;
      if (encoded) resolve(encoded);
      else reject(Error('Datei ist nicht lesbar.'));
    };
    reader.readAsDataURL(file);
  });
  return { broker, content };
}
