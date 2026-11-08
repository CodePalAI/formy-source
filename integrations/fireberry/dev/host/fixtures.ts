/* Sample data for the local host. Everything here is marked "(דוגמה)". */

const query = new URLSearchParams(location.search)

/** ?org=, ?user= and ?email= start a fresh organization (a clean first run) on the same local stack. */
export const USER = {
  id: query.get('user') ?? 'a6a54dd6-9cfe-4a3e-9135-a9ffc3a662f6',
  fullName: query.get('name') ?? 'תומר גל',
  organizationId: query.get('org') ?? '6faa241f-590b-47d8-bff9-9f61076c8ee2',
  license: null,
  email: query.get('email') ?? 'owner.fireberry@example.test',
}

type Row = Record<string, unknown>

export function freshRecords(): Record<string, { objectType: number; id: string; row: Row }> {
  return {
    'account:shimrit': {
      objectType: 1,
      id: '9b48a43f-1597-430e-a61d-f5a5921b376e',
      row: {
        accountid: '9B48A43F-1597-430E-A61D-F5A5921B376E', accountname: 'שמרית נרקיס (דוגמה)', telephone1: '054-6518740',
        emailaddress1: null, idnumber: '333333333', billingstreet: null, billingcity: 'חיפה', billingzipcode: null,
        birthdaydate: null, needs: null, isvalidforemailcode: null, isvalidforemail: null, statuscode: 6, status: 'חדש',
      },
    },
    'account:avi': {
      objectType: 1,
      id: '48456dbe-eade-46a7-be6c-9f38167517bb',
      row: {
        accountid: '48456DBE-EADE-46A7-BE6C-9F38167517BB', accountname: 'אבי מרקוביץ (דוגמה)', telephone1: '0522222222',
        emailaddress1: 'avim@example.com', idnumber: '123456782', billingstreet: 'הרצל 12', billingcity: 'תל אביב',
        billingzipcode: '6100000', birthdaydate: '1984-03-02T00:00:00', needs: null, isvalidforemailcode: 1, isvalidforemail: 'כן',
        statuscode: 2, status: 'לקוח פעיל',
      },
    },
    'account:empty': {
      objectType: 1,
      id: '11111111-2222-4333-8444-555555555555',
      row: {
        accountid: '11111111-2222-4333-8444-555555555555', accountname: 'חברת השקעות ונכסים בע״מ (ישראל) שותפות מוגבלת (דוגמה)',
        telephone1: '03-6123456', emailaddress1: null, idnumber: null, billingstreet: null, billingcity: null, billingzipcode: null,
        birthdaydate: null, needs: null, isvalidforemailcode: null, isvalidforemail: null, statuscode: 9, status: 'בתהליך',
      },
    },
    'opportunity:deal': {
      objectType: 4,
      id: '217f13f8-fc64-4a5f-b0c9-9847a7c0d371',
      row: {
        opportunityid: '217F13F8-FC64-4A5F-B0C9-9847A7C0D371', name: 'ציוד היקפי - אבי (דוגמה)', statuscode: 2, status: 'מגע ראשוני',
        accountid: '48456DBE-EADE-46A7-BE6C-9F38167517BB', pcfsystemfield101: 1410, estimatedvalue: null,
      },
    },
  }
}

const field = (name: string, label: string, type: string, extra: Row = {}) => ({ name, label, type, readonly: false, required: false, ...extra })

export const FIELDS: Record<number, ReturnType<typeof field>[]> = {
  1: [
    field('accountname', 'שם לקוח', 'text'),
    field('firstname', 'שם פרטי', 'text'),
    field('lastname', 'שם משפחה', 'text'),
    field('telephone1', 'טלפון ראשי', 'telephone'),
    field('telephone2', 'טלפון משני', 'telephone'),
    field('emailaddress1', 'דואר אלקטרוני', 'emailAddress'),
    field('idnumber', 'ת.ז./ח.פ.', 'text'),
    field('billingstreet', 'רחוב', 'text'),
    field('billingcity', 'עיר', 'text'),
    field('billingzipcode', 'מיקוד', 'text'),
    field('birthdaydate', 'תאריך יום הולדת', 'date'),
    field('needs', 'צרכים', 'textArea'),
    field('description', 'תיאור', 'textArea'),
    field('isvalidforemailcode', 'שליחת דואר אלקטרוני', 'picklist', { options: [{ value: 1, textValue: 'כן', order: 1 }, { value: 2, textValue: 'לא', order: 2 }] }),
    field('statuscode', 'סטטוס', 'picklist', { options: [{ value: 2, textValue: 'לקוח פעיל', order: 3 }, { value: 6, textValue: 'חדש', order: 1 }, { value: 9, textValue: 'בתהליך', order: 2 }] }),
    field('accountageindays', 'ותק', 'number', { readonly: true }),
    field('createdon', 'נוצר בתאריך', 'dateTime', { readonly: true }),
  ],
  4: [
    field('name', 'שם עסקה', 'text'),
    field('pcfsystemfield101', 'סה״כ שווי עסקה', 'number'),
    field('estimatedvalue', 'ללא שימוש', 'number'),
    field('statuscode', 'סטטוס', 'picklist', { options: [{ value: 1, textValue: 'חדש', order: 1 }, { value: 2, textValue: 'מגע ראשוני', order: 2 }, { value: 6, textValue: 'נמכר', order: 3 }] }),
    field('accountid', 'לקוח', 'lookUp', { relatedObjectType: 1 }),
    field('description', 'תיאור', 'textArea'),
  ],
}
