// Las guías siempre nacen como copias locales, sin programación.
export const guides=[
  ['condition','Decidir con un campo JSON','Consulta un usuario. Si activo vale true, sigue la salida Sí. Cambia el valor a false en la condición para probar la otra ruta.'],
  ['refresh','Recuperar una petición con 401','El servicio devuelve 401. CuyMan renueva un token ficticio y repite la petición una vez. Busca Recuperado en el historial.'],
  ['parallel','Consultar dos servicios a la vez','A y B empiezan juntas. Unión espera a ambas y envía sus dos resultados a Eco. Abre el JSON de Eco para verlos.'],
  ['combined','Combinar paralelo, 401 y condición','A renueva su token mientras B solicita un identificador. Tras la unión, la condición comprueba A.ok y elige una ruta.']
]

export function parallelBlock(make,x,y) {
  const fork=make('parallel',x,y),a=make('http',x+315,y-100),b=make('http',x+315,y+100)
  const join=make('join',x+630,y)
  Object.assign(fork,{name:'En paralelo',success:a.id,error:b.id,join:join.id})
  Object.assign(a,{name:'Servicio A',success:join.id})
  Object.assign(b,{name:'Servicio B',success:join.id})
  Object.assign(join,{name:'Unir resultados',policy:'all'})
  return [fork,a,b,join]
}

export function guideFlow(make,flow,id,origin) {
  const url=path=>origin+'/api/'+path
  const nodes=[]
  function service(name,path,x,y) {
    const n=Object.assign(make('http',x,y),{name,url:url(path)})
    nodes.push(n)
    return n
  }
  function refresh(n) {
    Object.assign(n,{name:'Servicio privado',url:url('guia/privado')})
    const c=Object.assign(make('condition',n.x+300,n.y+190),{name:'Renovar sesión',mode:'refresh',url:url('guia/renovar'),success:n.success})
    n.error=c.id
    nodes.push(c)
  }
  function decide(n,path,x,y) {
    const c=Object.assign(make('condition',x,y),{name:'¿'+path+' es verdadero?',mode:'route',rule:'json',path,equals:'true'})
    n.success=c.id
    c.success=service('Confirmar','eco?resultado=si',x+300,y-100).id
    c.error=service('Revisar','eco?resultado=no',x+300,y+100).id
    nodes.push(c)
  }
  if (id==='condition') decide(service('Consultar usuario','usuarios/1',40,165),'activo',340,165)
  else if (id==='refresh') {
    const n=service('Servicio privado','guia/privado',40,40)
    n.success=service('Continuar','eco?acceso=ok',650,40).id
    refresh(n)
  } else {
    const [fork,a,b,join]=parallelBlock(make,40,185)
    nodes.push(fork,a,b,join)
    b.name='B · Generar identificador'
    if (id==='combined') {
      a.y=35
      b.y=440
      join.x+=305
      join.y=112
      refresh(a)
      decide(join,'A.ok',join.x+300,join.y)
    } else {
      Object.assign(a,{name:'A · Consultar usuario',url:url('usuarios/1')})
      const echo=service('Eco de ambas respuestas','eco?nombre={{nombre}}&uuid={{uuid}}',980,185)
      echo.bindings={nombre:{from:a.id,field:'json',path:['nombre'],encodeQuery:true},uuid:{from:b.id,field:'json',path:['uuid']}}
      join.success=echo.id
    }
  }
  return {...flow,nodes,entry:nodes[0].id,name:guides.find(g=>g[0]===id)[1],enabled:false,mac:false}
}
