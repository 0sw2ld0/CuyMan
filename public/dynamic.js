// Variables dinámicas: {{$randomEmail}}, {{$timestamp}}… con los nombres de Postman. Son datos de prueba,
// nunca secretos, y cada uso da un valor distinto.

// También se evalúa dentro de QuickJS, así que no usa nada de fuera. Sin nombre devuelve la lista de variables.
export function dynamicValue(name) {
  if (name !== undefined && !name.startsWith('$')) return
  const int = (min, max) => min + Math.floor(Math.random() * (max - min + 1))
  const of = text => {
    const list = text.split(text.includes(',') ? ',' : ' ')
    return list[int(0, list.length - 1)]
  }
  const times = (n, make, separator = '') => Array.from({length: n}, make).join(separator)
  const chars = (n, from) => times(n, () => from[int(0, from.length - 1)])
  const digits = n => chars(n, '0123456789')
  const hex = n => chars(n, '0123456789abcdef')
  const letters = 'abcdefghijklmnopqrstuvwxyz'
  const upper = text => text[0].toUpperCase() + text.slice(1)
  const day = 86400000
  const date = (from, to) => new Date(Date.now() + int(from * day, to * day)).toISOString()
  const uuid = () =>
    'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => (c === 'x' ? hex(1) : '89ab'[int(0, 3)]))

  const first = () =>
    of('Ana Bruno Camila Daniela Diego Elena Emma Gabriel Hugo Irene Javier Julia Leo Lucas Marta Nora Pablo Sara')
  const last = () =>
    of('Castro Diaz Flores Garcia Leon Lopez Mendoza Morales Quispe Ramos Rojas Ruiz Silva Soto Torres Vega')
  const city = () => of('Arequipa,Bogota,Buenos Aires,Cusco,Lima,Lisboa,Madrid,Mexico City,Quito,Santiago,Tacna')
  const country = () => of('Argentina,Bolivia,Chile,Colombia,Ecuador,Mexico,Peru,Portugal,Spain,Uruguay')
  const street = () => last() + ' ' + of('Avenue Street Road Lane')
  const company = () => last() + ' ' + of('Group,Inc,LLC,and Sons')
  const adjective = () => of('active bright calm digital fast local modern open portable secure simple virtual')
  const noun = () => of('alarm array card feed firewall matrix monitor panel port protocol sensor system')
  const verb = () => of('back up,bypass,copy,index,input,navigate,override,parse,program,quantify,reboot,transmit')
  const color = () => of('black blue cyan gold green indigo lime magenta orange pink purple red teal white yellow')
  const area = () => of('Accounts Brand Data Functionality Infrastructure Markets Operations Quality Research Security')
  const descriptor = () => of('Central Chief Direct Global Internal Lead National Regional Senior')
  const role = () => of('Administrator Analyst Architect Consultant Designer Developer Engineer Manager')
  const material = () => of('Concrete Cotton Granite Metal Plastic Rubber Steel Wooden')
  const product = () => of('Bacon Ball Bike Chair Computer Gloves Hat Keyboard Lamp Mouse Shirt Shoes Table')
  const quality = () => of('Awesome Ergonomic Fantastic Handmade Practical Refined Rustic Sleek Small')
  const domainWord = () => adjective() + '-' + noun()
  const suffix = () => of('com net org')
  // Dominios reservados: un correo o una URL de prueba nunca llega a nadie.
  const domain = () => domainWord() + '.example.' + suffix()
  const user = () => first().toLowerCase() + of('. _') + last().toLowerCase() + int(1, 99)
  const extension = () => of('csv docx gif html jpg json mp3 mp4 pdf png txt xlsx zip')
  const file = () => adjective() + '_' + noun()
  const lorem = () =>
    of(
      'amet aut consequatur dolor dolores ea est et eum fugit illum in ipsum iure laborum lorem magni nemo nihil odit omnis quae qui quia sit ut vel velit voluptas'
    )
  const loremWords = n => times(n, lorem, ' ')
  const sentence = () => upper(loremWords(int(5, 10))) + '.'
  const sentences = () => times(int(2, 5), sentence, ' ')
  const phrase = () => upper(`${verb()} the ${adjective()} ${noun()}, then ${verb()} the ${color()} ${noun()}.`)
  const phone = () => `${int(200, 999)}-555-0${int(100, 199)}`
  // Los dígitos de control del IBAN salen de 98 menos el resto entre 97 (ISO 7064).
  const iban = () => {
    const account = digits(20)
    let rest = 0
    for (const digit of account + '142800') rest = (rest * 10 + Number(digit)) % 97
    return 'ES' + String(98 - rest).padStart(2, '0') + account
  }

  const make = {
    timestamp: () => Math.floor(Date.now() / 1000),
    isoTimestamp: () => new Date().toISOString(),
    guid: uuid,
    randomUUID: uuid,
    randomInt: () => int(0, 1000),
    randomBoolean: () => Math.random() < 0.5,
    randomAlphaNumeric: () => chars(1, letters + '0123456789'),
    randomPassword: () => chars(15, letters + letters.toUpperCase() + '0123456789_'),
    randomColor: color,
    randomHexColor: () => '#' + hex(6),

    randomFirstName: first,
    randomLastName: last,
    randomFullName: () => first() + ' ' + last(),
    randomNamePrefix: () => of('Dr. Miss Mr. Mrs. Ms.'),
    randomNameSuffix: () => of('I II III IV Jr. Sr. PhD MD'),
    randomUserName: user,
    randomEmail: () => user() + '@example.' + suffix(),
    randomExampleEmail: () => user() + '@example.' + suffix(),
    randomPhoneNumber: phone,
    randomPhoneNumberExt: () => int(1, 99) + '-' + phone(),
    randomJobArea: area,
    randomJobDescriptor: descriptor,
    randomJobTitle: () => [descriptor(), area(), role()].join(' '),
    randomJobType: role,

    randomCity: city,
    randomStreetName: street,
    randomStreetAddress: () => int(1, 9999) + ' ' + street(),
    randomCountry: country,
    randomCountryCode: () => of('AR BO CL CO EC ES MX PE PT UY'),
    randomLatitude: () => (int(-900000, 900000) / 10000).toFixed(4),
    randomLongitude: () => (int(-1800000, 1800000) / 10000).toFixed(4),
    randomLocale: () => of('de en es fr it ja pt qu zh'),

    randomDateFuture: () => date(1, 365),
    randomDatePast: () => date(-365, -1),
    randomDateRecent: () => date(-1, 0),
    randomWeekday: () => of('Monday Tuesday Wednesday Thursday Friday Saturday Sunday'),
    randomMonth: () => of('January February March April May June July August September October November December'),

    randomIP: () => times(4, () => int(1, 254), '.'),
    randomIPV6: () => times(8, () => hex(4), ':'),
    randomMACAddress: () => times(6, () => hex(2), ':'),
    randomProtocol: () => of('http https'),
    randomUrl: () => 'https://' + domain(),
    randomDomainName: domain,
    randomDomainSuffix: suffix,
    randomDomainWord: domainWord,
    randomUserAgent: () =>
      `Mozilla/5.0 (${of('Windows NT 10.0; Win64; x64,Macintosh; Intel Mac OS X 10_15_7,X11; Linux x86_64')}) Gecko/20100101 Firefox/${int(100, 140)}.0`,
    randomSemver: () => times(3, () => int(0, 9), '.'),

    randomCompanyName: company,
    randomCompanySuffix: () => of('Group,Inc,LLC,and Sons'),
    randomDepartment: () => of('Books Clothing Electronics Garden Grocery Health Home Music Sports Tools Toys'),
    randomProduct: product,
    randomProductName: () => [quality(), material(), product()].join(' '),
    randomProductAdjective: quality,
    randomProductMaterial: material,
    randomPrice: () => (int(100, 99999) / 100).toFixed(2),
    randomBankAccount: () => digits(8),
    randomBankAccountName: () => of('Checking,Savings,Credit Card,Investment,Home Loan') + ' Account',
    randomBankAccountIban: iban,
    randomBankAccountBic: () => chars(4, letters.toUpperCase()) + of('ES PE PT') + digits(2),
    randomCreditCardMask: () => digits(4),
    randomTransactionType: () => of('deposit invoice payment withdrawal'),
    randomCurrencyCode: () => of('ARS BRL CLP COP EUR GBP JPY MXN PEN USD'),
    randomCurrencyName: () => of('Euro,Mexican Peso,Pound Sterling,Sol,US Dollar,Yen'),
    randomCurrencySymbol: () => of('$ £ ¥ € S/'),

    randomFileName: () => file() + '.' + extension(),
    randomFileType: () => of('application audio font image text video'),
    randomFileExt: extension,
    randomMimeType: () => of('application/json application/pdf image/png text/csv text/html video/mp4'),
    randomFilePath: () => `/${noun()}/${file()}.${extension()}`,
    randomDirectoryPath: () => `/${noun()}/${noun()}`,
    randomImageUrl: () => `https://${domain()}/${file()}.png`,
    randomAvatarImage: () => `https://${domain()}/avatars/${uuid()}.jpg`,

    randomNoun: noun,
    randomVerb: verb,
    randomIngverb: () =>
      of('backing up,bypassing,calculating,copying,indexing,parsing,programming,quantifying,synthesizing'),
    randomAdjective: adjective,
    randomWord: () => of([noun(), adjective(), color()].join(',')),
    randomWords: () => times(int(2, 5), () => of([noun(), adjective(), color()].join(',')), ' '),
    randomAbbreviation: () => of('AI API CSS GB HTTP JSON PCI RAM SDD SQL SSL TCP USB XML'),
    randomPhrase: phrase,
    randomLoremWord: lorem,
    randomLoremWords: () => loremWords(3),
    randomLoremSentence: sentence,
    randomLoremSentences: sentences,
    randomLoremParagraph: sentences,
    randomLoremParagraphs: () => times(3, sentences, '\n\n'),
    randomLoremText: sentences,
    randomLoremLines: () => times(int(2, 4), sentence, '\n'),
    randomLoremSlug: () => times(3, lorem, '-')
  }
  if (name === undefined) return Object.keys(make).map(key => '$' + key)
  const key = name.slice(1)
  if (Object.hasOwn(make, key)) return String(make[key]())
}
export const dynamicNames = dynamicValue()

// Sustituye solo las variables dinámicas. Con `json`, un texto con saltos de línea no rompe el documento.
export const fillDynamic = (text, json) =>
  text.replace(/{{\s*(\$[^{}]+?)\s*}}/g, (reference, name) => {
    const value = dynamicValue(name)
    if (value === undefined) return reference
    return json ? JSON.stringify(value).slice(1, -1) : value
  })
