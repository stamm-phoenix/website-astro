import type { RegisteredRoute } from './routes';

export const REISETAGEBUCH_ROUTES: RegisteredRoute[] = [
  {
    name: 'internReisetagebuch',
    methods: ['GET', 'POST'],
    authLevel: 'anonymous',
    route: 'intern/reisetagebuch',
  },
  {
    name: 'internReisetagebuchItem',
    methods: ['GET', 'PATCH', 'DELETE'],
    authLevel: 'anonymous',
    route: 'intern/reisetagebuch/{id:int}',
  },
  {
    name: 'internReisetagebuchPersonen',
    methods: ['GET', 'POST'],
    authLevel: 'anonymous',
    route: 'intern/reisetagebuch/{id:int}/personen',
  },
  {
    name: 'internReisetagebuchPerson',
    methods: ['PATCH', 'DELETE'],
    authLevel: 'anonymous',
    route: 'intern/reisetagebuch/{id:int}/personen/{personId:int}',
  },
  {
    name: 'internReisetagebuchBeitraege',
    methods: ['POST'],
    authLevel: 'anonymous',
    route: 'intern/reisetagebuch/{id:int}/beitraege',
  },
  {
    name: 'internReisetagebuchBeitrag',
    methods: ['PATCH', 'DELETE'],
    authLevel: 'anonymous',
    route: 'intern/reisetagebuch/{id:int}/beitraege/{beitragId:int}',
  },
  {
    name: 'internReisetagebuchFotos',
    methods: ['POST'],
    authLevel: 'anonymous',
    route: 'intern/reisetagebuch/{id:int}/fotos',
  },
  {
    name: 'internReisetagebuchFoto',
    methods: ['GET', 'DELETE'],
    authLevel: 'anonymous',
    route: 'intern/reisetagebuch/{id:int}/fotos/{fotoId:int}',
  },
  {
    name: 'internReisetagebuchGesehen',
    methods: ['POST'],
    authLevel: 'anonymous',
    route: 'intern/reisetagebuch/{id:int}/gesehen',
  },
  {
    name: 'internReisetagebuchOrte',
    methods: ['GET'],
    authLevel: 'anonymous',
    route: 'intern/reisetagebuch/orte',
  },
  {
    name: 'internKarteKachel',
    methods: ['GET'],
    authLevel: 'anonymous',
    route: 'intern/karte/{style}/{z}/{x}/{y}',
  },
  {
    name: 'internKarteQuelle',
    methods: ['GET'],
    authLevel: 'anonymous',
    route: 'intern/karte-quelle/{style}/{z}',
  },
];
