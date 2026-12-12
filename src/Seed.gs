/**
 * Datos de demostración + inicialización del proyecto.
 * Se ejecuta automáticamente la primera vez que se abre el web app.
 */

function ensureReady_() {
  ensureAllSheets_();
  if (getSetting('initialized') === 'true') return;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try {
    if (getSetting('initialized') !== 'true') seedDemoData_();
  } finally {
    lock.releaseLock();
  }
}

function seedDemoData_() {
  var keep = {};
  ['allowed_emails', 'owner_email', 'dry_run', 'daily_cap', 'batch_size', 'inbox_label',
    'sender_name', 'usps_api_key', 'meta_app_id', 'meta_verify_token', 'meta_app_secret',
    'meta_page_id', 'meta_page_token', 'ig_account_id', 'ig_token', 'wa_phone_id', 'wa_token'].forEach(function (k) {
    keep[k] = getSetting(k);
  });

  Object.keys(SHEETS).forEach(function (name) {
    if (name !== 'Settings') clearSheet_(name);
  });

  Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
    if (keep[k]) setSetting(k, keep[k]);
  });

  var owner = ownerEmail();
  setSetting('owner_email', owner || '');
  setSetting('initialized', 'true');

  var today = new Date();
  function iso(days) {
    var d = new Date(today.getTime());
    d.setDate(d.getDate() + days);
    return d.toISOString();
  }
  function at(days, hour, minute) {
    var d = new Date(today.getTime());
    d.setDate(d.getDate() + days);
    d.setHours(hour, minute || 0, 0, 0);
    return d.toISOString();
  }
  function mins(offset) {
    var d = new Date(today.getTime());
    d.setMinutes(d.getMinutes() + offset);
    return d.toISOString();
  }

  /* ---------------------------------------------------------------- */
  /* Usuarios                                                          */
  /* ---------------------------------------------------------------- */
  var users = [
    { id: 'USR-1001', email: 'valeria@luxegrip.co', nombre: 'Valeria Cruz', rol: 'Ejecutiva B2B Enterprise', activo: 'true', meta_q4: 450000, avatar: 'VC' },
    { id: 'USR-1002', email: 'mateo@luxegrip.co', nombre: 'Mateo Villalobos', rol: 'Ejecutivo B2B Enterprise', activo: 'true', meta_q4: 400000, avatar: 'MV' },
    { id: 'USR-1003', email: 'andres@luxegrip.co', nombre: 'Andrés Morales', rol: 'Ejecutivo Alto Volumen', activo: 'true', meta_q4: 350000, avatar: 'AM' },
    { id: 'USR-1004', email: 'camila@luxegrip.co', nombre: 'Camila Duarte', rol: 'Ejecutiva Alto Volumen', activo: 'true', meta_q4: 300000, avatar: 'CD' },
    { id: 'USR-1005', email: 'marina@luxegrip.co', nombre: 'Marina Silva', rol: 'Ejecutiva B2B Enterprise', activo: 'true', meta_q4: 320000, avatar: 'MS' },
    { id: 'USR-1006', email: 'diego@luxegrip.co', nombre: 'Diego Navarro', rol: 'Ejecutivo Alto Volumen', activo: 'true', meta_q4: 280000, avatar: 'DN' },
    { id: 'USR-1007', email: 'javier@luxegrip.co', nombre: 'Javier Ríos', rol: 'Ejecutivo B2B Enterprise', activo: 'true', meta_q4: 360000, avatar: 'JR' },
    { id: 'USR-1008', email: 'sofia@luxegrip.co', nombre: 'Sofía Mendoza', rol: 'VP de Ingresos', activo: 'true', meta_q4: 0, avatar: 'SM' },
    { id: 'USR-1009', email: 'karla@luxegrip.co', nombre: 'Karla Figueroa', rol: 'Jefa de Bodega', activo: 'true', meta_q4: 0, avatar: 'KF' },
    { id: 'USR-1010', email: 'oscar@luxegrip.co', nombre: 'Óscar Peña', rol: 'Coordinador de Despachos', activo: 'true', meta_q4: 0, avatar: 'OP' },
    { id: 'USR-1011', email: 'natalia@luxegrip.co', nombre: 'Natalia Duque', rol: 'Coordinadora de Tráfico', activo: 'true', meta_q4: 0, avatar: 'ND' },
    { id: 'USR-1012', email: 'simon@luxegrip.co', nombre: 'Simón Aguirre', rol: 'Especialista en Publicidad', activo: 'true', meta_q4: 0, avatar: 'SA' }
  ];
  if (owner && !users.some(function (u) { return u.email.toLowerCase() === owner; })) {
    users.push({
      id: 'USR-' + (1009 + users.length),
      email: owner,
      nombre: owner.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); }),
      rol: 'Administrador',
      activo: 'true',
      meta_q4: 0,
      avatar: initials_(owner.split('@')[0])
    });
  }
  appendMany_('Users', users);
  setSetting('meta_q4', String(users.reduce(function (s, u) { return s + Number(u.meta_q4 || 0); }, 0)));

  /* ---------------------------------------------------------------- */
  /* Cuentas                                                           */
  /* ---------------------------------------------------------------- */
  appendMany_('Accounts', [
    { id: 'ACC-1001', nombre: 'AeroTech Industrial', dominio: 'aerotech.io', industria: 'Manufactura', tamano: 'Enterprise', salud: 92, arr: 320000, riesgo: 'bajo', owner: 'Valeria Cruz', direccion: '4100 Congress Ave Suite 200', ciudad: 'Austin', estado: 'TX', zip: '78701', created_at: iso(-420) },
    { id: 'ACC-1002', nombre: 'Grupo Solaris', dominio: 'gruposolaris.com', industria: 'Energía', tamano: 'Enterprise', salud: 78, arr: 240000, riesgo: 'alto', owner: 'Sofía Mendoza', direccion: '1201 Fannin St Floor 14', ciudad: 'Houston', estado: 'TX', zip: '77002', created_at: iso(-610) },
    { id: 'ACC-1003', nombre: 'NorteLogística S.A.', dominio: 'nortelog.com', industria: 'Logística', tamano: 'Mid-Market', salud: 81, arr: 145000, riesgo: 'medio', owner: 'Javier Ríos', direccion: '2200 Ross Ave Suite 900', ciudad: 'Dallas', estado: 'TX', zip: '75201', created_at: iso(-300) },
    { id: 'ACC-1004', nombre: 'Finanzas Andinas', dominio: 'finanzasandinas.com', industria: 'Servicios financieros', tamano: 'Mid-Market', salud: 74, arr: 98500, riesgo: 'medio', owner: 'Andrés Morales', direccion: '701 Brickell Ave Suite 1200', ciudad: 'Miami', estado: 'FL', zip: '33101', created_at: iso(-260) },
    { id: 'ACC-1005', nombre: 'Vértice Retail', dominio: 'verticeretail.com', industria: 'Retail', tamano: 'Mid-Market', salud: 79, arr: 74000, riesgo: 'bajo', owner: 'Camila Duarte', direccion: '350 S Grand Ave', ciudad: 'Los Ángeles', estado: 'CA', zip: '90001', created_at: iso(-190) },
    { id: 'ACC-1006', nombre: 'BioSalud Express', dominio: 'biosalud.com', industria: 'Salud', tamano: 'SMB', salud: 68, arr: 18400, riesgo: 'medio', owner: 'Diego Navarro', direccion: '125 Park Ave 8th Floor', ciudad: 'Nueva York', estado: 'NY', zip: '10001', created_at: iso(-120) },
    { id: 'ACC-1007', nombre: 'Kinetix Energía', dominio: 'kinetix.com', industria: 'Energía', tamano: 'Enterprise', salud: 71, arr: 112000, riesgo: 'bajo', owner: 'Marina Silva', direccion: '711 Navarro St Suite 400', ciudad: 'San Antonio', estado: 'TX', zip: '78201', created_at: iso(-95) },
    { id: 'ACC-1008', nombre: 'Brightline Foods', dominio: 'brightlinefoods.com', industria: 'Alimentos', tamano: 'Mid-Market', salud: 84, arr: 132000, riesgo: 'bajo', owner: 'Camila Duarte', direccion: '1700 Post Oak Blvd', ciudad: 'Houston', estado: 'TX', zip: '77019', created_at: iso(-88) },
    { id: 'ACC-1009', nombre: 'Rancho del Valle', dominio: 'ranchodelvalle.com', industria: 'Agropecuario', tamano: 'Mid-Market', salud: 88, arr: 96000, riesgo: 'bajo', owner: 'Mateo Villalobos', direccion: '845 Ranch Road 12', ciudad: 'Austin', estado: 'TX', zip: '78704', created_at: iso(-76) },
    { id: 'ACC-1010', nombre: 'Fort Bend Outfitters', dominio: 'fortbendoutfitters.com', industria: 'Retail', tamano: 'SMB', salud: 76, riesgo: 'medio', owner: 'Camila Duarte', direccion: '4900 Highway 6 Suite 300', ciudad: 'Fort Worth', estado: 'TX', zip: '76102', arr: 42000, created_at: iso(-64) },
    { id: 'ACC-1011', nombre: 'Rio Grande Supply', dominio: 'riograndesupply.com', industria: 'Distribución', tamano: 'Mid-Market', salud: 81, arr: 68000, riesgo: 'bajo', owner: 'Andrés Morales', direccion: '501 E San Antonio Ave', ciudad: 'El Paso', estado: 'TX', zip: '79901', created_at: iso(-58) },
    { id: 'ACC-1012', nombre: 'Sierra Leather Works', dominio: 'sierraleather.com', industria: 'Manufactura', tamano: 'SMB', salud: 72, riesgo: 'medio', owner: 'Valeria Cruz', direccion: '330 W Grayson St', ciudad: 'San Antonio', estado: 'TX', zip: '78205', arr: 38000, created_at: iso(-44) },
    { id: 'ACC-1013', nombre: 'Gulf Coast Marine', dominio: 'gulfcoastmarine.com', industria: 'Náutica', tamano: 'Mid-Market', salud: 79, arr: 84000, riesgo: 'bajo', owner: 'Sofía Mendoza', direccion: '900 Biscayne Blvd', ciudad: 'Miami', estado: 'FL', zip: '33131', created_at: iso(-52) },
    { id: 'ACC-1014', nombre: 'Pacific Saddlery', dominio: 'pacificsaddlery.com', industria: 'Retail', tamano: 'SMB', salud: 74, riesgo: 'medio', owner: 'Marina Silva', direccion: '2100 Kettner Blvd Suite 5', ciudad: 'San Diego', estado: 'CA', zip: '92101', arr: 33000, created_at: iso(-36) },
    { id: 'ACC-1015', nombre: 'Empire Trading Co.', dominio: 'empiretradingco.com', industria: 'Distribución', tamano: 'Mid-Market', salud: 83, arr: 128000, riesgo: 'bajo', owner: 'Diego Navarro', direccion: '1500 Broadway Suite 600', ciudad: 'Nueva York', estado: 'NY', zip: '10013', created_at: iso(-28) }
  ]);

  /* ---------------------------------------------------------------- */
  /* Contactos                                                         */
  /* ---------------------------------------------------------------- */
  appendMany_('Contacts', [
    { id: 'CON-2001', nombre: 'Carlos Méndez', email: 'carlos.mendez@aerotech.io', telefono: '+1 512 555 0142', accountId: 'ACC-1001', cuenta: 'AeroTech Industrial', cargo: 'CTO', rol_comite: 'Campeón técnico', postura: 'A favor', canal_pref: 'Correo', notas: 'Valida SSO y SOC2.', created_at: iso(-400) },
    { id: 'CON-2002', nombre: 'Patricia Lara', email: 'patricia.lara@aerotech.io', telefono: '+1 512 555 0188', accountId: 'ACC-1001', cuenta: 'AeroTech Industrial', cargo: 'Directora Legal', rol_comite: 'Aprobadora', postura: 'En revisión', canal_pref: 'Correo', notas: 'Revisa el MSA.', created_at: iso(-380) },
    { id: 'CON-2003', nombre: 'Roberto Guzmán', email: 'roberto.guzman@aerotech.io', telefono: '+1 512 555 0110', accountId: 'ACC-1001', cuenta: 'AeroTech Industrial', cargo: 'VP Finanzas', rol_comite: 'Decisor', postura: 'A favor', canal_pref: 'WhatsApp', notas: 'Aprueba presupuesto.', created_at: iso(-370) },
    { id: 'CON-2004', nombre: 'Daniela Rossi', email: 'daniela.rossi@aerotech.io', telefono: '+1 512 555 0199', accountId: 'ACC-1001', cuenta: 'AeroTech Industrial', cargo: 'Gerente de Operaciones', rol_comite: 'Usuario clave', postura: 'A favor', canal_pref: 'Correo', notas: 'Piloto completado.', created_at: iso(-350) },
    { id: 'CON-2005', nombre: 'Elena Vázquez', email: 'elena.vazquez@gruposolaris.com', telefono: '+1 713 555 0121', accountId: 'ACC-1002', cuenta: 'Grupo Solaris', cargo: 'CFO', rol_comite: 'Decisor', postura: 'En revisión', canal_pref: 'Correo', notas: 'Sensible al plazo de implementación.', created_at: iso(-500) },
    { id: 'CON-2006', nombre: 'Javier Ríos', email: 'javier.rios@nortelog.com', telefono: '+1 214 555 0177', accountId: 'ACC-1003', cuenta: 'NorteLogística S.A.', cargo: 'Director de TI', rol_comite: 'Campeón técnico', postura: 'A favor', canal_pref: 'Correo', notas: 'Pidió anexo de seguridad.', created_at: iso(-280) },
    { id: 'CON-2007', nombre: 'Lucía Torres', email: 'lucia.torres@finanzasandinas.com', telefono: '+1 305 555 0133', accountId: 'ACC-1004', cuenta: 'Finanzas Andinas', cargo: 'Head of Ops', rol_comite: 'Campeón', postura: 'A favor', canal_pref: 'WhatsApp', notas: 'Demo técnica agendada.', created_at: iso(-240) },
    { id: 'CON-2008', nombre: 'Raúl Ortega', email: 'raul.ortega@verticeretail.com', telefono: '+1 213 555 0155', accountId: 'ACC-1005', cuenta: 'Vértice Retail', cargo: 'Gerente Comercial', rol_comite: 'Usuario clave', postura: 'En revisión', canal_pref: 'WhatsApp', notas: 'Evalúa 45 licencias.', created_at: iso(-180) },
    { id: 'CON-2009', nombre: 'Diego Navarro', email: 'diego.navarro@biosalud.com', telefono: '+1 212 555 0166', accountId: 'ACC-1006', cuenta: 'BioSalud Express', cargo: 'COO', rol_comite: 'Decisor', postura: 'A favor', canal_pref: 'Correo', notas: 'Interesado en alto volumen.', created_at: iso(-110) },
    { id: 'CON-2010', nombre: 'Marina Silva', email: 'marina.silva@kinetix.com', telefono: '+1 210 555 0144', accountId: 'ACC-1007', cuenta: 'Kinetix Energía', cargo: 'VP Operaciones', rol_comite: 'Decisor', postura: 'En revisión', canal_pref: 'Correo', notas: 'Discovery pendiente.', created_at: iso(-90) },
    { id: 'CON-2011', nombre: 'Sofía Ramírez', email: 'sofia.ramirez@brightlinefoods.com', telefono: '+1 713 555 0170', accountId: 'ACC-1008', cuenta: 'Brightline Foods', cargo: 'Directora Comercial', rol_comite: 'Decisor', postura: 'A favor', canal_pref: 'Correo', notas: 'Recompra trimestral de cachas grabadas.', created_at: iso(-80) },
    { id: 'CON-2012', nombre: 'Héctor Villarreal', email: 'hector@ranchodelvalle.com', telefono: '+1 512 555 0161', accountId: 'ACC-1009', cuenta: 'Rancho del Valle', cargo: 'Propietario', rol_comite: 'Decisor', postura: 'A favor', canal_pref: 'WhatsApp', notas: 'Pide lotes con empaque de regalo.', created_at: iso(-70) },
    { id: 'CON-2013', nombre: 'Grace Whitfield', email: 'grace@fortbendoutfitters.com', telefono: '+1 817 555 0129', accountId: 'ACC-1010', cuenta: 'Fort Bend Outfitters', cargo: 'Gerente de Tienda', rol_comite: 'Usuario clave', postura: 'A favor', canal_pref: 'Correo', notas: 'Reposición mensual de hebillas.', created_at: iso(-60) },
    { id: 'CON-2014', nombre: 'Luis Barrera', email: 'luis@riograndesupply.com', telefono: '+1 915 555 0188', accountId: 'ACC-1011', cuenta: 'Rio Grande Supply', cargo: 'Compras', rol_comite: 'Decisor', postura: 'En revisión', canal_pref: 'Correo', notas: 'Negocia flete consolidado a El Paso.', created_at: iso(-50) },
    { id: 'CON-2015', nombre: 'Ana Beltrán', email: 'ana@sierraleather.com', telefono: '+1 210 555 0117', accountId: 'ACC-1012', cuenta: 'Sierra Leather Works', cargo: 'Producción', rol_comite: 'Usuario clave', postura: 'A favor', canal_pref: 'WhatsApp', notas: 'Interesada en fundas vaqueras.', created_at: iso(-40) },
    { id: 'CON-2016', nombre: 'Mark Sullivan', email: 'mark@gulfcoastmarine.com', telefono: '+1 305 555 0166', accountId: 'ACC-1013', cuenta: 'Gulf Coast Marine', cargo: 'Operaciones', rol_comite: 'Decisor', postura: 'A favor', canal_pref: 'Correo', notas: 'Pedido estacional de gorras.', created_at: iso(-45) },
    { id: 'CON-2017', nombre: 'Claire Nguyen', email: 'claire@pacificsaddlery.com', telefono: '+1 619 555 0133', accountId: 'ACC-1014', cuenta: 'Pacific Saddlery', cargo: 'Dueña', rol_comite: 'Decisor', postura: 'En revisión', canal_pref: 'Correo', notas: 'Quiere muestras de cacha antes de reordenar.', created_at: iso(-30) },
    { id: 'CON-2018', nombre: 'Adam Goldberg', email: 'adam@empiretradingco.com', telefono: '+1 212 555 0115', accountId: 'ACC-1015', cuenta: 'Empire Trading Co.', cargo: 'Category Manager', rol_comite: 'Decisor', postura: 'A favor', canal_pref: 'Correo', notas: 'Consolida compras de tres tiendas.', created_at: iso(-24) }
  ]);

  /* ---------------------------------------------------------------- */
  /* Oportunidades                                                     */
  /* ---------------------------------------------------------------- */
  var deals = [
    { id: 'OPP-2001', accountId: 'ACC-1001', cuenta: 'AeroTech Industrial', etapa: 'negociacion', estado: 'abierto', valor: 320000, score: 89, flujo: 'B2B Ciclo Largo', probabilidad: 85, cierre_estimado: iso(13), contacto: 'Carlos Méndez', siguiente_accion: 'Incluir cláusula de expansión de 50 asientos con 10% de descuento por firma antes del viernes.', origen: 'WhatsApp Business', owner: 'Valeria Cruz', created_at: iso(-95), updated_at: iso(-1), cerrado_en: '' },
    { id: 'OPP-2002', accountId: 'ACC-1002', cuenta: 'Grupo Solaris', etapa: 'propuesta', estado: 'abierto', valor: 240000, score: 64, flujo: 'B2B Ciclo Largo', probabilidad: 60, cierre_estimado: iso(18), contacto: 'Elena Vázquez', siguiente_accion: 'Sin respuesta de la CFO desde hace 6 días. Enviar resumen ejecutivo de ROI.', origen: 'Instagram DM & Reels', owner: 'Sofía Mendoza', created_at: iso(-120), updated_at: iso(-6), cerrado_en: '' },
    { id: 'OPP-2003', accountId: 'ACC-1003', cuenta: 'NorteLogística S.A.', etapa: 'propuesta', estado: 'abierto', valor: 145000, score: 84, flujo: 'B2B Ciclo Largo', probabilidad: 75, cierre_estimado: iso(22), contacto: 'Javier Ríos', siguiente_accion: 'Enviar anexo de seguridad y confirmar cierre del 18 de diciembre.', origen: 'Facebook Lead Ads', owner: 'Javier Ríos', created_at: iso(-70), updated_at: iso(-2), cerrado_en: '' },
    { id: 'OPP-2004', accountId: 'ACC-1004', cuenta: 'Finanzas Andinas', etapa: 'descubrimiento', estado: 'abierto', valor: 98500, score: 72, flujo: 'B2B Ciclo Largo', probabilidad: 45, cierre_estimado: iso(40), contacto: 'Lucía Torres', siguiente_accion: 'Demo técnica el jueves; preparar caso de éxito bancario.', origen: 'Cotizador Web Directo', owner: 'Andrés Morales', created_at: iso(-45), updated_at: iso(-3), cerrado_en: '' },
    { id: 'OPP-2005', accountId: 'ACC-1005', cuenta: 'Vértice Retail', etapa: 'descubrimiento', estado: 'abierto', valor: 74000, score: 79, flujo: 'Alto Volumen', probabilidad: 50, cierre_estimado: iso(45), contacto: 'Raúl Ortega', siguiente_accion: 'Validar las 45 licencias y el volumen mensual estimado.', origen: 'WhatsApp Business', owner: 'Camila Duarte', created_at: iso(-38), updated_at: iso(-4), cerrado_en: '' },
    { id: 'OPP-2006', accountId: 'ACC-1006', cuenta: 'BioSalud Express', etapa: 'calificacion', estado: 'abierto', valor: 18400, score: 91, flujo: 'Alto Volumen', probabilidad: 30, cierre_estimado: iso(25), contacto: 'Diego Navarro', siguiente_accion: 'Confirmar demo de alto volumen y enviar invitación automática.', origen: 'Facebook Lead Ads', owner: 'Diego Navarro', created_at: iso(-12), updated_at: iso(-1), cerrado_en: '' },
    { id: 'OPP-2007', accountId: 'ACC-1007', cuenta: 'Kinetix Energía', etapa: 'calificacion', estado: 'abierto', valor: 112000, score: 68, flujo: 'B2B Ciclo Largo', probabilidad: 25, cierre_estimado: iso(60), contacto: 'Marina Silva', siguiente_accion: 'Agendar discovery con el equipo de operaciones.', origen: 'Instagram DM & Reels', owner: 'Marina Silva', created_at: iso(-20), updated_at: iso(-5), cerrado_en: '' },
    { id: 'OPP-2008', accountId: 'ACC-1001', cuenta: 'AeroTech Industrial', etapa: 'propuesta', estado: 'abierto', valor: 96000, score: 77, flujo: 'Alto Volumen', probabilidad: 65, cierre_estimado: iso(30), contacto: 'Carlos Méndez', siguiente_accion: 'Presentar propuesta de expansión a las sedes de Monterrey.', origen: 'WhatsApp Business', owner: 'Valeria Cruz', created_at: iso(-30), updated_at: iso(-2), cerrado_en: '' },
    { id: 'OPP-2009', accountId: 'ACC-1002', cuenta: 'Grupo Solaris', etapa: 'calificacion', estado: 'abierto', valor: 48000, score: 58, flujo: 'Alto Volumen', probabilidad: 20, cierre_estimado: iso(70), contacto: 'Elena Vázquez', siguiente_accion: 'Solicitar el presupuesto 2027 y el alcance por planta.', origen: 'Cotizador Web Directo', owner: 'Sofía Mendoza', created_at: iso(-9), updated_at: iso(-1), cerrado_en: '' },

    /* Ganadas (Q4) */
    { id: 'OPP-1901', accountId: 'ACC-1002', cuenta: 'Grupo Solaris', etapa: 'negociacion', estado: 'ganado', valor: 432000, score: 95, flujo: 'B2B Ciclo Largo', probabilidad: 100, cierre_estimado: iso(-40), contacto: 'Elena Vázquez', siguiente_accion: 'Renovación anual firmada.', origen: 'WhatsApp Business', owner: 'Valeria Cruz', created_at: iso(-85), updated_at: iso(-40), cerrado_en: iso(-40) },
    { id: 'OPP-1902', accountId: 'ACC-1007', cuenta: 'Kinetix Energía', etapa: 'negociacion', estado: 'ganado', valor: 30000, score: 88, flujo: 'Alto Volumen', probabilidad: 100, cierre_estimado: iso(-32), contacto: 'Marina Silva', siguiente_accion: 'Piloto ampliado a dos plantas.', origen: 'Instagram DM & Reels', owner: 'Valeria Cruz', created_at: iso(-77), updated_at: iso(-32), cerrado_en: iso(-32) },
    { id: 'OPP-1903', accountId: 'ACC-1003', cuenta: 'NorteLogística S.A.', etapa: 'negociacion', estado: 'ganado', valor: 310000, score: 92, flujo: 'B2B Ciclo Largo', probabilidad: 100, cierre_estimado: iso(-28), contacto: 'Javier Ríos', siguiente_accion: 'Contrato anual firmado.', origen: 'Facebook Lead Ads', owner: 'Mateo Villalobos', created_at: iso(-73), updated_at: iso(-28), cerrado_en: iso(-28) },
    { id: 'OPP-1904', accountId: 'ACC-1005', cuenta: 'Vértice Retail', etapa: 'negociacion', estado: 'ganado', valor: 58500, score: 86, flujo: 'Alto Volumen', probabilidad: 100, cierre_estimado: iso(-24), contacto: 'Raúl Ortega', siguiente_accion: 'Rollout a 12 tiendas.', origen: 'WhatsApp Business', owner: 'Mateo Villalobos', created_at: iso(-69), updated_at: iso(-24), cerrado_en: iso(-24) },
    { id: 'OPP-1905', accountId: 'ACC-1004', cuenta: 'Finanzas Andinas', etapa: 'negociacion', estado: 'ganado', valor: 245000, score: 90, flujo: 'B2B Ciclo Largo', probabilidad: 100, cierre_estimado: iso(-21), contacto: 'Lucía Torres', siguiente_accion: 'Implementación iniciada.', origen: 'Cotizador Web Directo', owner: 'Andrés Morales', created_at: iso(-66), updated_at: iso(-21), cerrado_en: iso(-21) },
    { id: 'OPP-1906', accountId: 'ACC-1006', cuenta: 'BioSalud Express', etapa: 'negociacion', estado: 'ganado', valor: 170000, score: 83, flujo: 'Alto Volumen', probabilidad: 100, cierre_estimado: iso(-18), contacto: 'Diego Navarro', siguiente_accion: 'Onboarding en curso.', origen: 'Facebook Lead Ads', owner: 'Camila Duarte', created_at: iso(-63), updated_at: iso(-18), cerrado_en: iso(-18) },
    { id: 'OPP-1907', accountId: 'ACC-1007', cuenta: 'Kinetix Energía', etapa: 'negociacion', estado: 'ganado', valor: 210000, score: 87, flujo: 'B2B Ciclo Largo', probabilidad: 100, cierre_estimado: iso(-14), contacto: 'Marina Silva', siguiente_accion: 'Firma de contrato marco.', origen: 'Instagram DM & Reels', owner: 'Marina Silva', created_at: iso(-59), updated_at: iso(-14), cerrado_en: iso(-14) },
    { id: 'OPP-1908', accountId: 'ACC-1006', cuenta: 'BioSalud Express', etapa: 'negociacion', estado: 'ganado', valor: 196000, score: 85, flujo: 'Alto Volumen', probabilidad: 100, cierre_estimado: iso(-11), contacto: 'Diego Navarro', siguiente_accion: 'Segunda fase aprobada.', origen: 'WhatsApp Business', owner: 'Diego Navarro', created_at: iso(-56), updated_at: iso(-11), cerrado_en: iso(-11) },
    { id: 'OPP-1909', accountId: 'ACC-1003', cuenta: 'NorteLogística S.A.', etapa: 'negociacion', estado: 'ganado', valor: 240000, score: 88, flujo: 'B2B Ciclo Largo', probabilidad: 100, cierre_estimado: iso(-7), contacto: 'Javier Ríos', siguiente_accion: 'SLA firmado.', origen: 'Facebook Lead Ads', owner: 'Javier Ríos', created_at: iso(-52), updated_at: iso(-7), cerrado_en: iso(-7) },

    /* Perdidas */
    { id: 'OPP-1951', accountId: 'ACC-1005', cuenta: 'Vértice Retail', etapa: 'propuesta', estado: 'perdido', valor: 85000, score: 41, flujo: 'Alto Volumen', probabilidad: 0, cierre_estimado: iso(-40), contacto: 'Raúl Ortega', siguiente_accion: 'Perdida por presupuesto.', origen: 'Cotizador Web Directo', owner: 'Mateo Villalobos', created_at: iso(-160), updated_at: iso(-40), cerrado_en: iso(-40) },
    { id: 'OPP-1952', accountId: 'ACC-1006', cuenta: 'BioSalud Express', etapa: 'calificacion', estado: 'perdido', valor: 35000, score: 38, flujo: 'Alto Volumen', probabilidad: 0, cierre_estimado: iso(-26), contacto: 'Diego Navarro', siguiente_accion: 'Eligió competidor.', origen: 'Instagram DM & Reels', owner: 'Camila Duarte', created_at: iso(-120), updated_at: iso(-26), cerrado_en: iso(-26) },
    { id: 'OPP-1953', accountId: 'ACC-1002', cuenta: 'Grupo Solaris', etapa: 'propuesta', estado: 'perdido', valor: 62000, score: 44, flujo: 'B2B Ciclo Largo', probabilidad: 0, cierre_estimado: iso(-50), contacto: 'Elena Vázquez', siguiente_accion: 'Sin presupuesto este año.', origen: 'WhatsApp Business', owner: 'Sofía Mendoza', created_at: iso(-200), updated_at: iso(-50), cerrado_en: iso(-50) }
  ];
  appendMany_('Deals', deals);

  /* ---------------------------------------------------------------- */
  /* Actividad                                                         */
  /* ---------------------------------------------------------------- */
  appendMany_('Activities', [
    { id: 'ACT-3001', dealId: 'OPP-2001', accountId: 'ACC-1001', cuenta: 'AeroTech Industrial', tipo: 'reunion', titulo: 'Resumen IA · Videollamada técnica', detalle: 'Carlos Méndez (CTO) confirmó validación de SSO y cumplimiento SOC2. Aprobado el paso a firma legal.', actor: 'Copiloto IA', canal: 'Videollamada', estado: 'completado', fecha: at(0, 9, 40) },
    { id: 'ACT-3002', dealId: 'OPP-2001', accountId: 'ACC-1001', cuenta: 'AeroTech Industrial', tipo: 'email', titulo: 'Correo · Borrador de MSA enviado', detalle: 'Abierto 4 veces por el equipo jurídico de AeroTech en las últimas 24 horas.', actor: 'Valeria Cruz', canal: 'Correo', estado: 'enviado', fecha: at(-2, 16, 15) },
    { id: 'ACT-3003', dealId: 'OPP-2001', accountId: 'ACC-1001', cuenta: 'AeroTech Industrial', tipo: 'hito', titulo: 'Hito · Prueba piloto completada', detalle: 'Adopción del 94% entre los 35 ingenieros de planta durante 14 días.', actor: 'Daniela Rossi', canal: 'Producto', estado: 'completado', fecha: at(-7, 11, 0) },
    { id: 'ACT-3004', dealId: 'OPP-2002', accountId: 'ACC-1002', cuenta: 'Grupo Solaris', tipo: 'email', titulo: 'Correo · Propuesta abierta 3 veces', detalle: 'Sin respuesta al contrato de $240k en 6 días. Borrador de ROI listo en Bandeja IA.', actor: 'Elena Vázquez', canal: 'Correo', estado: 'recibido', fecha: at(-6, 10, 20) },
    { id: 'ACT-3005', dealId: 'OPP-2002', accountId: 'ACC-1002', cuenta: 'Grupo Solaris', tipo: 'llamada', titulo: 'Llamada · Revisión de plazo de implementación', detalle: 'Fricción con el arranque en Q1. Se ofreció despliegue el 6 de enero sin costo.', actor: 'Sofía Mendoza', canal: 'Teléfono', estado: 'completado', fecha: at(-9, 15, 0) },
    { id: 'ACT-3006', dealId: 'OPP-2003', accountId: 'ACC-1003', cuenta: 'NorteLogística S.A.', tipo: 'email', titulo: 'Correo · Solicitud de anexo de seguridad', detalle: 'Javier Ríos pidió el anexo para cerrar el 18 de diciembre.', actor: 'Javier Ríos', canal: 'Correo', estado: 'recibido', fecha: at(-1, 12, 5) },
    { id: 'ACT-3007', dealId: 'OPP-2004', accountId: 'ACC-1004', cuenta: 'Finanzas Andinas', tipo: 'email', titulo: 'Correo · Caso de éxito bancario', detalle: 'Secuencia paso 3 lista para revisión en Bandeja IA.', actor: 'Lucía Torres', canal: 'Correo', estado: 'enviado', fecha: at(-3, 17, 30) },
    { id: 'ACT-3008', dealId: 'OPP-2005', accountId: 'ACC-1005', cuenta: 'Vértice Retail', tipo: 'email', titulo: 'Correo · Validación de licencias', detalle: 'Pendiente confirmar volumen mensual.', actor: 'Camila Duarte', canal: 'Correo', estado: 'enviado', fecha: at(-4, 9, 10) },
    { id: 'ACT-3009', dealId: 'OPP-2006', accountId: 'ACC-1006', cuenta: 'BioSalud Express', tipo: 'email', titulo: 'Correo · Confirmación de demo', detalle: 'Auto-envío de confirmación de demo de alto volumen.', actor: 'Automatización', canal: 'Correo', estado: 'enviado', fecha: at(-1, 8, 45) },
    { id: 'ACT-3010', dealId: 'OPP-2007', accountId: 'ACC-1007', cuenta: 'Kinetix Energía', tipo: 'nota', titulo: 'Nota · Discovery pendiente', detalle: 'Marina Silva pidió reagendar con operaciones.', actor: 'Marina Silva', canal: 'Correo', estado: 'pendiente', fecha: at(-5, 14, 0) },
    { id: 'ACT-3011', dealId: 'OPP-2008', accountId: 'ACC-1001', cuenta: 'AeroTech Industrial', tipo: 'llamada', titulo: 'Llamada · Alcance de expansión', detalle: 'Se definieron 50 asientos adicionales para Monterrey.', actor: 'Valeria Cruz', canal: 'Teléfono', estado: 'completado', fecha: at(-2, 13, 20) },
    { id: 'ACT-3012', dealId: 'OPP-2009', accountId: 'ACC-1002', cuenta: 'Grupo Solaris', tipo: 'email', titulo: 'Correo · Solicitud de presupuesto 2027', detalle: 'Enviado al equipo de compras.', actor: 'Sofía Mendoza', canal: 'Correo', estado: 'recibido', fecha: at(-1, 16, 40) },
    { id: 'ACT-3013', dealId: 'OPP-2001', accountId: 'ACC-1001', cuenta: 'AeroTech Industrial', tipo: 'email', titulo: 'Correo · Seguimiento de contrato', detalle: 'Recordatorio de firma enviado al comité.', actor: 'Valeria Cruz', canal: 'Correo', estado: 'enviado', fecha: at(-4, 10, 0) },
    { id: 'ACT-3014', dealId: 'OPP-2003', accountId: 'ACC-1003', cuenta: 'NorteLogística S.A.', tipo: 'email', titulo: 'Correo · Envío de propuesta', detalle: 'Propuesta enviada y abierta por el cliente.', actor: 'Javier Ríos', canal: 'Correo', estado: 'enviado', fecha: at(-8, 11, 45) },
    { id: 'ACT-3015', dealId: 'OPP-2002', accountId: 'ACC-1002', cuenta: 'Grupo Solaris', tipo: 'email', titulo: 'Correo · Respuesta de compras', detalle: 'Solicitan desglose de costos por planta.', actor: 'Elena Vázquez', canal: 'Correo', estado: 'recibido', fecha: at(-3, 9, 30) },
    { id: 'ACT-3016', dealId: 'OPP-2001', accountId: 'ACC-1001', cuenta: 'AeroTech Industrial', tipo: 'email', titulo: 'Correo · Comentarios legales al MSA', detalle: 'Legal devolvió el contrato con dos comentarios menores sobre la cláusula de auditoría.', actor: 'Patricia Lara', canal: 'Correo', estado: 'recibido', fecha: at(-1, 11, 20) },
    { id: 'ACT-3017', dealId: 'OPP-2004', accountId: 'ACC-1004', cuenta: 'Finanzas Andinas', tipo: 'email', titulo: 'Correo · Confirmación de demo', detalle: 'Lucía confirmó la demo técnica del jueves a las 10:00.', actor: 'Lucía Torres', canal: 'Correo', estado: 'recibido', fecha: at(-2, 9, 15) },
    { id: 'ACT-3018', dealId: 'OPP-2005', accountId: 'ACC-1005', cuenta: 'Vértice Retail', tipo: 'email', titulo: 'Correo · Desglose por tienda', detalle: 'Piden el detalle de licencias por punto de venta antes de la propuesta.', actor: 'Raúl Ortega', canal: 'Correo', estado: 'recibido', fecha: at(-2, 16, 45) }
  ]);

  /* ---------------------------------------------------------------- */
  /* Bandeja de correos                                                */
  /* ---------------------------------------------------------------- */
  appendMany_('Emails', [
    { id: 'EMA-3001', contacto: 'Elena Vázquez', email: 'elena.vazquez@gruposolaris.com', cuenta: 'Grupo Solaris', accountId: 'ACC-1002', asunto: 'Renovación anual · Propuesta ajustada', cuerpo: 'Hola Elena,\n\nPara facilitar la aprobación financiera de Grupo Solaris antes del cierre de año, confirmamos que el equipo de implementación puede iniciar el despliegue el 6 de enero sin costo adicional de arranque.\n\n¿Te funciona una llamada breve de 10 minutos mañana a las 10:00 para revisar el anexo final?\n\nSaludos,\nSofía Mendoza', tono: 'Ejecutivo directo', estado: 'borrador', secuencia: 'Recuperación CFO', paso: '2/4', programado: '', enviado: '', threadId: '', error: '', creado: at(-1, 18, 0) },
    { id: 'EMA-3002', contacto: 'Javier Ríos', email: 'javier.rios@nortelog.com', cuenta: 'NorteLogística S.A.', accountId: 'ACC-1003', asunto: 'Anexo de seguridad y siguiente paso', cuerpo: 'Hola Javier,\n\nAdjunto el anexo de seguridad que solicitaste. Incluye el detalle de cifrado, retención y auditoría SOC2.\n\nCon esto podríamos cerrar el 18 de diciembre como acordamos. ¿Lo revisas con tu equipo legal?\n\nSaludos,\nJavier Ríos', tono: 'Técnico consultivo', estado: 'borrador', secuencia: 'Cierre B2B', paso: '1/3', programado: '', enviado: '', threadId: '', error: '', creado: at(-1, 12, 10) },
    { id: 'EMA-3003', contacto: 'Lucía Torres', email: 'lucia.torres@finanzasandinas.com', cuenta: 'Finanzas Andinas', accountId: 'ACC-1004', asunto: 'Caso de éxito · Banco regional redujo 38% el tiempo de alta', cuerpo: 'Hola Lucía,\n\nComo lo conversamos en la demo, te comparto el caso de un banco regional que redujo el tiempo de alta de clientes en 38% en el primer trimestre.\n\n¿Te sirve que lo revisemos juntos el jueves antes de la demo técnica?\n\nSaludos,\nAndrés Morales', tono: 'Técnico consultivo', estado: 'borrador', secuencia: 'Recuperación CFO', paso: '3/4', programado: '', enviado: '', threadId: '', error: '', creado: at(-2, 17, 35) },
    { id: 'EMA-3004', contacto: 'Diego Navarro', email: 'diego.navarro@biosalud.com', cuenta: 'BioSalud Express', accountId: 'ACC-1006', asunto: 'Confirmación de demo · Alto volumen', cuerpo: 'Hola Diego,\n\nConfirmamos tu demo para el jueves a las 15:00. Veremos el flujo de alto volumen con 2.000 registros diarios.\n\nSi necesitas mover el horario, responde este correo.\n\nSaludos,\nDiego Navarro', tono: 'Ágil de alto volumen', estado: 'borrador', secuencia: 'Calificación instantánea', paso: '1/2', programado: '', enviado: '', threadId: '', error: '', creado: at(-1, 8, 50) },
    { id: 'EMA-3005', contacto: 'Raúl Ortega', email: 'raul.ortega@verticeretail.com', cuenta: 'Vértice Retail', accountId: 'ACC-1005', asunto: '45 licencias · Propuesta de rollout', cuerpo: 'Hola Raúl,\n\nTe preparé una propuesta de rollout en tres fases para las 45 licencias, empezando por las 12 tiendas de mayor rotación.\n\n¿La revisamos esta semana?\n\nSaludos,\nCamila Duarte', tono: 'Ejecutivo directo', estado: 'borrador', secuencia: '', paso: '', programado: '', enviado: '', threadId: '', error: '', creado: at(-2, 10, 5) },
    { id: 'EMA-3006', contacto: 'Marina Silva', email: 'marina.silva@kinetix.com', cuenta: 'Kinetix Energía', accountId: 'ACC-1007', asunto: 'Discovery con operaciones', cuerpo: 'Hola Marina,\n\nQuedó pendiente el discovery con tu equipo de operaciones. ¿Te parece el martes a las 9:00?\n\nSaludos,\nMarina Silva', tono: 'Técnico consultivo', estado: 'borrador', secuencia: '', paso: '', programado: '', enviado: '', threadId: '', error: '', creado: at(-3, 15, 20) },
    { id: 'EMA-3007', contacto: 'Carlos Méndez', email: 'carlos.mendez@aerotech.io', cuenta: 'AeroTech Industrial', accountId: 'ACC-1001', asunto: 'Borrador de MSA', cuerpo: 'Hola Carlos,\n\nAdjunto el borrador del MSA con la cláusula de expansión comentada.\n\nSaludos,\nValeria Cruz', tono: 'Ejecutivo directo', estado: 'enviado', secuencia: 'Cierre B2B', paso: '2/3', programado: at(-2, 16, 0), enviado: at(-2, 16, 15), threadId: '', error: '', creado: at(-3, 9, 0) },
    { id: 'EMA-3008', contacto: 'Javier Ríos', email: 'javier.rios@nortelog.com', cuenta: 'NorteLogística S.A.', accountId: 'ACC-1003', asunto: 'Propuesta comercial NorteLogística', cuerpo: 'Hola Javier,\n\nTe comparto la propuesta con el detalle por sede.\n\nSaludos,\nJavier Ríos', tono: 'Ejecutivo directo', estado: 'enviado', secuencia: 'Cierre B2B', paso: '1/3', programado: at(-8, 11, 0), enviado: at(-8, 11, 45), threadId: '', error: '', creado: at(-9, 10, 0) }
  ]);

  /* ---------------------------------------------------------------- */
  /* Automatizaciones                                                  */
  /* ---------------------------------------------------------------- */
  appendMany_('Automations', [
    { id: 'AUT-4001', nombre: 'Recuperación CFO', flujo: 'B2B Ciclo Largo', disparador: 'Propuesta abierta 3+ veces sin respuesta en 5 días', condicion: 'Ejecutivo directo con resumen ROI', accion: 'Enviar a Bandeja IA para aprobación', activa: 'true', cuentas: 4, ejecuciones: 68, metrica: 'Tasa de desbloqueo 68%', created_at: iso(-120) },
    { id: 'AUT-4002', nombre: 'Calificación instantánea', flujo: 'Alto Volumen', disparador: 'Nuevo registro web con dominio corporativo', condicion: 'Ágil de alto volumen', accion: 'Auto-enviar invitación de demo en horario local', activa: 'true', cuentas: 27, ejecuciones: 294, metrica: 'Respuesta en < 90 seg', created_at: iso(-90) },
    { id: 'AUT-4003', nombre: 'Onboarding post-venta', flujo: 'B2B Ciclo Largo', disparador: 'Contrato firmado', condicion: 'Técnico consultivo con plan de adopción', accion: 'Enviar a Bandeja IA para aprobación', activa: 'false', cuentas: 0, ejecuciones: 0, metrica: 'Sin ejecuciones', created_at: iso(-30) }
  ]);

  /* ---------------------------------------------------------------- */
  /* Cotizaciones                                                      */
  /* ---------------------------------------------------------------- */
  appendMany_('Quotes', [
    { id: 'QTE-4092', numero: '#QT-4092', accountId: 'ACC-1001', cuenta: 'AeroTech Industrial', estado: 'borrador', descuento: 10, subtotal: 320000, envio: 420, total: 288420, moneda: 'USD', validez: iso(28), firmante: 'Roberto Campos (VP Operaciones)', created_at: iso(-5) },
    { id: 'QTE-4091', numero: '#QT-4091', accountId: 'ACC-1002', cuenta: 'Grupo Solaris', estado: 'borrador', descuento: 15, subtotal: 240000, envio: 0, total: 204000, moneda: 'USD', validez: iso(21), firmante: 'Elena Vázquez (CFO)', created_at: iso(-8) },
    { id: 'QTE-4090', numero: '#QT-4090', accountId: 'ACC-1003', cuenta: 'NorteLogística S.A.', estado: 'enviada_firma', descuento: 0, subtotal: 145000, envio: 380, total: 145380, moneda: 'USD', validez: iso(14), firmante: 'Javier Ríos (Director de TI)', created_at: iso(-12) }
  ]);

  appendMany_('QuoteItems', [
    { id: 'QIT-5001', quoteId: 'QTE-4092', concepto: 'Suite Luxe Grip Enterprise', detalle: 'Licencia anual multi-región · SLA 99.95%', cantidad: 120, unidad: 'asientos', precio_unitario: 2160, subtotal: 259200 },
    { id: 'QIT-5002', quoteId: 'QTE-4092', concepto: 'Motor Predictivo IA y Scoring', detalle: 'Pronóstico de cierre y secuencias automatizadas', cantidad: 1, unidad: 'módulo', precio_unitario: 42000, subtotal: 42000 },
    { id: 'QIT-5003', quoteId: 'QTE-4092', concepto: 'Implementación Dedicada y Migración', detalle: 'Integración ERP + capacitación ejecutiva', cantidad: 1, unidad: 'paquete', precio_unitario: 18800, subtotal: 18800 },
    { id: 'QIT-5004', quoteId: 'QTE-4091', concepto: 'Suite Luxe Grip Enterprise', detalle: 'Licencia anual · 80 asientos', cantidad: 80, unidad: 'asientos', precio_unitario: 2400, subtotal: 192000 },
    { id: 'QIT-5005', quoteId: 'QTE-4091', concepto: 'Implementación Dedicada', detalle: 'Migración y capacitación', cantidad: 1, unidad: 'paquete', precio_unitario: 48000, subtotal: 48000 },
    { id: 'QIT-5006', quoteId: 'QTE-4090', concepto: 'Suite Luxe Grip Growth', detalle: 'Licencia anual · 60 asientos', cantidad: 60, unidad: 'asientos', precio_unitario: 2416.67, subtotal: 145000 }
  ]);

  /* Inventario vacío: los pedidos se capturan desde el CRM. */

  appendMany_('Shipments', [
    { id: 'SHP-8841', numero: '#SHP-8841', accountId: 'ACC-1001', cuenta: 'AeroTech Industrial', transportista: 'USPS', servicio: 'Priority Mail', guia: '9400 1118 9922 3849', estado: 'En tránsito', items: '120 Marca 1', peso: '4.8 kg · 40×30×25 cm', destino: 'Austin, TX 78701-4421', estado_geo: 'TX', eta: at(0, 16, 30), valor: 45600, created_at: iso(-1) },
    { id: 'SHP-8834', numero: '#SHP-8834', accountId: 'ACC-1002', cuenta: 'Grupo Solaris', transportista: 'FedEx', servicio: 'Priority', guia: '7749 2210 5518', estado: 'Retraso 24h', items: '80 Cacha 1', peso: '2.1 kg · 30×20×15 cm', destino: 'Houston, TX 77002', estado_geo: 'TX', eta: at(1, 11, 0), valor: 28800, created_at: iso(-3) },
    { id: 'SHP-8832', numero: '#SHP-8832', accountId: 'ACC-1005', cuenta: 'Vértice Retail', transportista: 'UPS', servicio: 'Ground', guia: '1Z 999 AA1 01 2345 6784', estado: 'Entregado', items: '45 Gorra 1', peso: '1.6 kg · 25×20×10 cm', destino: 'Los Angeles, CA 90001', estado_geo: 'CA', eta: at(-2, 14, 0), valor: 4781, created_at: iso(-6) },
    { id: 'SHP-8830', numero: '#SHP-8830', accountId: 'ACC-1006', cuenta: 'BioSalud Express', transportista: 'USPS', servicio: 'Ground Advantage', guia: '9400 1118 9922 1021', estado: 'Entregado', items: '20 Marca 1', peso: '0.9 kg · 20×15×10 cm', destino: 'New York, NY 10001', estado_geo: 'NY', eta: at(-4, 12, 0), valor: 7600, created_at: iso(-8) },
    { id: 'SHP-8829', numero: '#SHP-8829', accountId: 'ACC-1004', cuenta: 'Finanzas Andinas', transportista: 'DHL', servicio: 'Express', guia: 'JD0146000034521', estado: 'En tránsito', items: '30 Heblilla 1', peso: '1.2 kg · 25×20×10 cm', destino: 'Miami, FL 33101', estado_geo: 'FL', eta: at(2, 9, 0), valor: 11700, created_at: iso(-2) },
    { id: 'SHP-8828', numero: '#SHP-8828', accountId: 'ACC-1003', cuenta: 'NorteLogística S.A.', transportista: 'USPS', servicio: 'Priority Mail', guia: '9400 1118 9922 7755', estado: 'Entregado', items: '60 Cacha 1', peso: '2.4 kg · 30×25×15 cm', destino: 'Dallas, TX 75201', estado_geo: 'TX', eta: at(-6, 15, 0), valor: 21600, created_at: iso(-10) },

    /* Texas: varias cuentas, ciudades y comerciales */
    { id: 'SHP-8827', numero: '#SHP-8827', accountId: 'ACC-1009', cuenta: 'Rancho del Valle', transportista: 'FedEx', servicio: 'Home Delivery', guia: '7749 3310 0042', estado: 'En tránsito', items: '90 Marca 1 + 25 Funda Vaquera 1', peso: '6.2 kg · 45×35×30 cm', destino: 'Austin, TX 78704', estado_geo: 'TX', eta: at(1, 13, 30), valor: 37950, created_at: iso(-2) },
    { id: 'SHP-8826', numero: '#SHP-8826', accountId: 'ACC-1008', cuenta: 'Brightline Foods', transportista: 'UPS', servicio: '2nd Day Air', guia: '1Z 999 AA1 01 2345 1120', estado: 'Entregado', items: '60 Cacha 1 + 40 Gorra 1', peso: '3.4 kg · 35×25×20 cm', destino: 'Houston, TX 77019', estado_geo: 'TX', eta: at(-3, 10, 0), valor: 25850, created_at: iso(-5) },
    { id: 'SHP-8825', numero: '#SHP-8825', accountId: 'ACC-1010', cuenta: 'Fort Bend Outfitters', transportista: 'USPS', servicio: 'Priority Mail', guia: '9400 1118 9922 4480', estado: 'Entregado', items: '50 Heblilla 1', peso: '2.0 kg · 30×20×15 cm', destino: 'Fort Worth, TX 76102', estado_geo: 'TX', eta: at(-7, 16, 0), valor: 19500, created_at: iso(-11) },
    { id: 'SHP-8824', numero: '#SHP-8824', accountId: 'ACC-1011', cuenta: 'Rio Grande Supply', transportista: 'FedEx', servicio: 'Ground', guia: '7749 4415 0091', estado: 'Retraso 24h', items: '35 Marca 1', peso: '1.9 kg · 30×20×15 cm', destino: 'El Paso, TX 79901', estado_geo: 'TX', eta: at(0, 17, 15), valor: 13300, created_at: iso(-4) },
    { id: 'SHP-8823', numero: '#SHP-8823', accountId: 'ACC-1012', cuenta: 'Sierra Leather Works', transportista: 'DHL', servicio: 'Express', guia: 'JD0146000077112', estado: 'Entregado', items: '80 Gorra 1 + 10 Cacha 1', peso: '2.6 kg · 30×25×15 cm', destino: 'San Antonio, TX 78205', estado_geo: 'TX', eta: at(-9, 11, 30), valor: 12100, created_at: iso(-13) },
    { id: 'SHP-8822', numero: '#SHP-8822', accountId: 'ACC-1007', cuenta: 'Kinetix Energía', transportista: 'USPS', servicio: 'Priority Mail', guia: '9400 1118 9922 5507', estado: 'En tránsito', items: '40 Funda Vaquera 1', peso: '3.1 kg · 35×25×20 cm', destino: 'San Antonio, TX 78201', estado_geo: 'TX', eta: at(2, 15, 0), valor: 6000, created_at: iso(-1) },
    { id: 'SHP-8821', numero: '#SHP-8821', accountId: 'ACC-1002', cuenta: 'Grupo Solaris', transportista: 'UPS', servicio: 'Ground', guia: '1Z 999 AA1 01 2345 9081', estado: 'Entregado', items: '25 Marca 1 + 15 Gorra 1', peso: '2.2 kg · 30×20×15 cm', destino: 'Houston, TX 77002', estado_geo: 'TX', eta: at(-12, 9, 30), valor: 11094, created_at: iso(-16) },
    { id: 'SHP-8820', numero: '#SHP-8820', accountId: 'ACC-1001', cuenta: 'AeroTech Industrial', transportista: 'FedEx', servicio: 'Priority', guia: '7749 2210 8820', estado: 'Entregado', items: '18 Cacha 1', peso: '1.1 kg · 25×20×10 cm', destino: 'Austin, TX 78701', estado_geo: 'TX', eta: at(-14, 12, 0), valor: 6480, created_at: iso(-18) },
    { id: 'SHP-8819', numero: '#SHP-8819', accountId: 'ACC-1003', cuenta: 'NorteLogística S.A.', transportista: 'USPS', servicio: 'Ground Advantage', guia: '9400 1118 9922 6613', estado: 'Entregado', items: '30 Heblilla 1 + 20 Cacha 1', peso: '2.7 kg · 30×25×15 cm', destino: 'Dallas, TX 75201', estado_geo: 'TX', eta: at(-15, 14, 30), valor: 18900, created_at: iso(-20) },

    /* Otros estados */
    { id: 'SHP-8818', numero: '#SHP-8818', accountId: 'ACC-1013', cuenta: 'Gulf Coast Marine', transportista: 'UPS', servicio: 'Ground', guia: '1Z 999 AA1 01 2345 3344', estado: 'Entregado', items: '70 Gorra 1', peso: '2.8 kg · 30×25×20 cm', destino: 'Miami, FL 33131', estado_geo: 'FL', eta: at(-6, 13, 0), valor: 7438, created_at: iso(-9) },
    { id: 'SHP-8817', numero: '#SHP-8817', accountId: 'ACC-1014', cuenta: 'Pacific Saddlery', transportista: 'FedEx', servicio: 'Home Delivery', guia: '7749 4415 1120', estado: 'En tránsito', items: '30 Cacha 1', peso: '1.7 kg · 25×20×15 cm', destino: 'San Diego, CA 92101', estado_geo: 'CA', eta: at(1, 16, 0), valor: 10800, created_at: iso(-2) },
    { id: 'SHP-8816', numero: '#SHP-8816', accountId: 'ACC-1015', cuenta: 'Empire Trading Co.', transportista: 'USPS', servicio: 'Priority Mail', guia: '9400 1118 9922 7731', estado: 'Entregado', items: '12 Funda Vaquera 1 + 8 Gorra 1', peso: '1.4 kg · 25×20×10 cm', destino: 'New York, NY 10013', estado_geo: 'NY', eta: at(-5, 12, 30), valor: 2650, created_at: iso(-7) }
  ]);

  appendMany_('ShipmentEvents', [
    { id: 'SHV-6001', shipmentId: 'SHP-8841', fecha: at(-1, 8, 15), titulo: 'Etiqueta creada · Hub Central', detalle: 'Guía generada y validada con ZIP+4.' },
    { id: 'SHV-6002', shipmentId: 'SHP-8841', fecha: at(-1, 10, 42), titulo: 'Aceptado por USPS · Centro Norte', detalle: 'Paquete recibido en la oficina postal.' },
    { id: 'SHV-6003', shipmentId: 'SHP-8841', fecha: at(0, 13, 10), titulo: 'En tránsito hacia destino', detalle: 'Llegada estimada hoy a las 16:30.' },
    { id: 'SHV-6004', shipmentId: 'SHP-8834', fecha: at(-2, 9, 0), titulo: 'Retraso detectado', detalle: 'Aviso proactivo enviado a Elena Vázquez.' },
    { id: 'SHV-6005', shipmentId: 'SHP-8834', fecha: at(-1, 18, 30), titulo: 'Nueva fecha estimada', detalle: 'Reprogramado para mañana a las 11:00.' },

    /* Historiales adicionales para la guia del modal de ciudad */
    { id: 'SHV-6010', shipmentId: 'SHP-8827', fecha: at(-2, 9, 20), titulo: 'Etiqueta creada · Hub Central', detalle: '2 cajas · 6.2 kg.' },
    { id: 'SHV-6011', shipmentId: 'SHP-8827', fecha: at(-2, 15, 5), titulo: 'Recogido por FedEx', detalle: 'Recolección en muelle 3.' },
    { id: 'SHV-6012', shipmentId: 'SHP-8827', fecha: at(-1, 7, 40), titulo: 'En centro de clasificación · Memphis', detalle: 'Salida hacia Austin.' },
    { id: 'SHV-6013', shipmentId: 'SHP-8827', fecha: at(0, 6, 15), titulo: 'En reparto', detalle: 'Entrega estimada hoy antes de las 18:00.' },
    { id: 'SHV-6014', shipmentId: 'SHP-8826', fecha: at(-5, 11, 0), titulo: 'Etiqueta creada · Hub Central', detalle: 'Guía UPS 2nd Day Air.' },
    { id: 'SHV-6015', shipmentId: 'SHP-8826', fecha: at(-4, 8, 30), titulo: 'Entregado', detalle: 'Recibido por recepción de Brightline Foods.' },
    { id: 'SHV-6016', shipmentId: 'SHP-8828', fecha: at(-10, 10, 10), titulo: 'Etiqueta creada', detalle: 'Guía USPS Priority Mail.' },
    { id: 'SHV-6017', shipmentId: 'SHP-8828', fecha: at(-9, 9, 0), titulo: 'En tránsito', detalle: 'Salida del centro de Dallas.' },
    { id: 'SHV-6018', shipmentId: 'SHP-8828', fecha: at(-6, 15, 45), titulo: 'Entregado', detalle: 'Firmado por J. Ríos en almacén.' },
    { id: 'SHV-6019', shipmentId: 'SHP-8824', fecha: at(-4, 9, 30), titulo: 'Retraso por clima', detalle: 'Tormenta en la ruta a El Paso.' },
    { id: 'SHV-6020', shipmentId: 'SHP-8824', fecha: at(-3, 12, 0), titulo: 'Nueva fecha estimada', detalle: 'Reprogramado 24 h.' },
    { id: 'SHV-6021', shipmentId: 'SHP-8817', fecha: at(-2, 10, 0), titulo: 'Etiqueta creada · Hub Central', detalle: 'Guía FedEx Home Delivery.' },
    { id: 'SHV-6022', shipmentId: 'SHP-8817', fecha: at(-1, 14, 25), titulo: 'En reparto', detalle: 'Última milla en San Diego.' },
    { id: 'SHV-6023', shipmentId: 'SHP-8823', fecha: at(-13, 9, 0), titulo: 'Etiqueta creada', detalle: 'Guía DHL Express.' },
    { id: 'SHV-6024', shipmentId: 'SHP-8823', fecha: at(-9, 11, 30), titulo: 'Entregado', detalle: 'Recibido por A. Beltrán.' }
  ]);

  /* ---------------------------------------------------------------- */
  /* Integraciones                                                     */
  /* ---------------------------------------------------------------- */
  appendMany_('Integrations', [
    { id: 'INT-5001', nombre: 'Meta Business Platform', tipo: 'meta', activo: 'true', salud: '100% OK', ultima_sync: iso(-0.02), eventos_7d: 294, detalle: 'WhatsApp, Instagram y Lead Ads' },
    { id: 'INT-5002', nombre: 'USPS Logistics & Tracking', tipo: 'usps', activo: 'true', salud: '98.8% OK', ultima_sync: iso(-0.03), eventos_7d: 184, detalle: 'REST API v3 + webhooks' },
    { id: 'INT-5003', nombre: 'Gmail Sync', tipo: 'gmail', activo: 'true', salud: '100% OK', ultima_sync: iso(-0.01), eventos_7d: 162, detalle: 'Etiqueta LuxeGrip/CRM' },
    { id: 'INT-5004', nombre: 'Google Sheets (base de datos)', tipo: 'sheets', activo: 'true', salud: '100% OK', ultima_sync: iso(0), eventos_7d: 0, detalle: 'Hoja vinculada al proyecto' },
    { id: 'INT-5005', nombre: 'Stripe (pagos)', tipo: 'stripe', activo: 'false', salud: '—', ultima_sync: '', eventos_7d: 0, detalle: 'Sin configurar' },
    { id: 'INT-5006', nombre: 'Shopify (catálogo)', tipo: 'shopify', activo: 'false', salud: '—', ultima_sync: '', eventos_7d: 0, detalle: 'Sin configurar' }
  ]);

  appendMany_('IntegrationEvents', [
    { id: 'IEV-7001', integracion: 'USPS', evento: 'USPS: Out for Delivery', accion: 'Enviar plantilla WhatsApp Meta con guía en vivo', ejecuciones: 184, salud: '100% OK' },
    { id: 'IEV-7002', integracion: 'USPS', evento: 'USPS: Delivered', accion: 'Encuesta CSAT por WhatsApp + actualizar Salud 360°', ejecuciones: 162, salud: '98.8% OK' },
    { id: 'IEV-7003', integracion: 'Meta', evento: 'Meta Lead Ads: Nuevo lead', accion: 'Crear deal en Pipeline + validar ZIP+4 USPS', ejecuciones: 294, salud: '99.6% OK' }
  ]);

  appendMany_('Integrations', [
    { id: 'INT-5007', nombre: 'Facebook Messenger', tipo: 'messenger', activo: 'true', salud: '100% OK', ultima_sync: iso(-0.05), eventos_7d: 96, detalle: 'Página conectada por webhook' },
    { id: 'INT-5008', nombre: 'Instagram DM', tipo: 'instagram', activo: 'true', salud: '99.2% OK', ultima_sync: iso(-0.08), eventos_7d: 74, detalle: 'Cuenta profesional de Instagram' },
    { id: 'INT-5009', nombre: 'WhatsApp Business', tipo: 'whatsapp', activo: 'true', salud: '100% OK', ultima_sync: iso(-0.02), eventos_7d: 128, detalle: 'Cloud API · número del negocio' }
  ]);

  /* ---------------------------------------------------------------- */
  /* Conversaciones (Messenger, Instagram, WhatsApp)                   */
  /* ---------------------------------------------------------------- */
  appendMany_('Conversations', [
    {
      id: 'CNV-4001', canal: 'whatsapp', externo_id: '15125550161',
      participante: 'Héctor Villarreal', handle: '+1 (512) 555-0161', telefono: '15125550161',
      accountId: 'ACC-1009', cuenta: 'Rancho del Valle', contacto: 'Héctor Villarreal',
      estado: 'abierto', asignado: 'Valeria Cruz', no_leidos: 1,
      ultimo: 'Mejor 15 y con empaque de regalo.', ultima_fecha: mins(-30),
      created_at: at(-1, 8, 5), updated_at: mins(-30)
    },
    {
      id: 'CNV-4002', canal: 'messenger', externo_id: 'PSID-882314',
      participante: 'Marisol Guzmán', handle: 'Messenger · Marisol Guzmán', telefono: '',
      accountId: '', cuenta: '', contacto: '',
      estado: 'pendiente', asignado: '', no_leidos: 1,
      ultimo: 'Una Browning 1911.', ultima_fecha: mins(-150),
      created_at: at(-2, 16, 40), updated_at: mins(-150)
    },
    {
      id: 'CNV-4003', canal: 'instagram', externo_id: 'IGSID-771209',
      participante: '@cowboy.jett', handle: '@cowboy.jett', telefono: '',
      accountId: '', cuenta: '', contacto: '',
      estado: 'abierto', asignado: 'Marta Publicidad', no_leidos: 2,
      ultimo: 'Perfect, send me the link please 🙌', ultima_fecha: mins(-1500),
      created_at: at(-3, 12, 10), updated_at: mins(-1500)
    },
    {
      id: 'CNV-4004', canal: 'whatsapp', externo_id: '17135550170',
      participante: 'Sofía Ramírez', handle: '+1 (713) 555-0170', telefono: '17135550170',
      accountId: 'ACC-1008', cuenta: 'Brightline Foods', contacto: 'Sofía Ramírez',
      estado: 'cerrado', asignado: 'Mateo Villalobos', no_leidos: 0,
      ultimo: '¡Gracias! Llegó perfecto.', ultima_fecha: at(-4, 15, 5),
      created_at: at(-6, 10, 0), updated_at: at(-4, 15, 5)
    }
  ]);

  appendMany_('ChatMessages', [
    { id: 'MSG-3001', conversationId: 'CNV-4001', canal: 'whatsapp', direccion: 'entrante', autor: 'Héctor Villarreal', texto: 'Buenas, ¿la funda vaquera en cobre ya está disponible?', adjunto: '', externo_msg_id: 'wamid.demo.3001', estado: 'recibido', fecha: mins(-52), meta: '' },
    { id: 'MSG-3002', conversationId: 'CNV-4001', canal: 'whatsapp', direccion: 'saliente', autor: 'Luxe Grip', texto: 'Sí, Héctor. Tenemos 24 piezas en Hub Central. ¿Te aparto 10?', adjunto: '', externo_msg_id: '', estado: 'enviado', fecha: mins(-44), meta: '' },
    { id: 'MSG-3003', conversationId: 'CNV-4001', canal: 'whatsapp', direccion: 'entrante', autor: 'Héctor Villarreal', texto: 'Mejor 15 y con empaque de regalo.', adjunto: '', externo_msg_id: 'wamid.demo.3003', estado: 'recibido', fecha: mins(-30), meta: '' },

    { id: 'MSG-3004', conversationId: 'CNV-4002', canal: 'messenger', direccion: 'entrante', autor: 'Marisol Guzmán', texto: 'Hola, vi el anuncio de las cachas grabadas. ¿Hacen envíos a Florida?', adjunto: '', externo_msg_id: 'mid.demo.3004', estado: 'recibido', fecha: mins(-180), meta: '' },
    { id: 'MSG-3005', conversationId: 'CNV-4002', canal: 'messenger', direccion: 'saliente', autor: 'Luxe Grip', texto: '¡Claro! Enviamos a todo el país desde Austin, TX. ¿Qué modelo de pistola tienes?', adjunto: '', externo_msg_id: '', estado: 'enviado', fecha: mins(-168), meta: '' },
    { id: 'MSG-3006', conversationId: 'CNV-4002', canal: 'messenger', direccion: 'entrante', autor: 'Marisol Guzmán', texto: 'Una Browning 1911.', adjunto: '', externo_msg_id: 'mid.demo.3006', estado: 'recibido', fecha: mins(-150), meta: '' },

    { id: 'MSG-3007', conversationId: 'CNV-4003', canal: 'instagram', direccion: 'entrante', autor: '@cowboy.jett', texto: 'Do you ship the Longhorn holster to Montana?', adjunto: '', externo_msg_id: 'mid.demo.3007', estado: 'recibido', fecha: at(-2, 12, 10), meta: '' },
    { id: 'MSG-3008', conversationId: 'CNV-4003', canal: 'instagram', direccion: 'saliente', autor: 'Luxe Grip', texto: 'Yes, we ship nationwide. Delivery takes 3–5 days with USPS.', adjunto: '', externo_msg_id: '', estado: 'enviado', fecha: at(-2, 12, 25), meta: '' },
    { id: 'MSG-3009', conversationId: 'CNV-4003', canal: 'instagram', direccion: 'entrante', autor: '@cowboy.jett', texto: 'Perfect, send me the link please 🙌', adjunto: '', externo_msg_id: 'mid.demo.3009', estado: 'recibido', fecha: mins(-1500), meta: '' },

    { id: 'MSG-3010', conversationId: 'CNV-4004', canal: 'whatsapp', direccion: 'entrante', autor: 'Sofía Ramírez', texto: '¿Llegó el pedido de cachas grabadas?', adjunto: '', externo_msg_id: 'wamid.demo.3010', estado: 'recibido', fecha: at(-6, 10, 0), meta: '' },
    { id: 'MSG-3011', conversationId: 'CNV-4004', canal: 'whatsapp', direccion: 'saliente', autor: 'Luxe Grip', texto: 'Ya salió, guía 9400 1111 2222 3333. Llega el jueves.', adjunto: '', externo_msg_id: '', estado: 'entregado', fecha: at(-6, 10, 8), meta: '' },
    { id: 'MSG-3012', conversationId: 'CNV-4004', canal: 'whatsapp', direccion: 'entrante', autor: 'Sofía Ramírez', texto: '¡Gracias! Llegó perfecto.', adjunto: '', externo_msg_id: 'wamid.demo.3012', estado: 'recibido', fecha: at(-4, 15, 5), meta: '' }
  ]);
}

