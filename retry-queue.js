import {createCipheriv,createDecipheriv,createHash,randomBytes,randomUUID} from 'node:crypto'
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {defaultLoopLimit} from './public/flow-vars.js'

// No repetir datos de una ejecución antigua contra un destino modificado.
function fingerprint(n) {
  const {id,type,method,url,headers,body,command,cwd,bindings,forEach}=n
  return createHash('sha256').update(JSON.stringify({id,type,method,url,headers,body,command,cwd,bindings,
    from:forEach?.from,path:forEach?.path})).digest('hex')
}

export function retryQueue(dir,port,warn) {
  const groups=new Map()
  const file=join(dir,'retry-'+port+'.key')
  const maxBytes=24*1024*1024
  let key
  function localKey() {
    if (!key) {
      mkdirSync(dir,{recursive:true,mode:0o700})
      if (!existsSync(file)) writeFileSync(file,randomBytes(32),{mode:0o600,flag:'wx'})
      key=readFileSync(file)
    }
    return key
  }
  // Los valores resueltos no se incluyen en el historial ni en la API de consulta.
  function seal(text) {
    const iv=randomBytes(12)
    const cipher=createCipheriv('aes-256-gcm',localKey(),iv)
    const data=Buffer.concat([cipher.update(text,'utf8'),cipher.final()])
    return Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64')
  }
  function open(encoded) {
    const data=Buffer.from(encoded,'base64')
    const cipher=createDecipheriv('aes-256-gcm',localKey(),data.subarray(0,12))
    cipher.setAuthTag(data.subarray(12,28))
    return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString())
  }
  function add(group,encoded) {
    if (!group.rows.length) return
    const text=JSON.stringify(group)
    const size=Buffer.byteLength(text)
    if (size>maxBytes) return warn('El lote de fallidos supera 24 MiB y no se puede guardar.')
    if (!group.volatile && !encoded) {
      try { encoded=seal(text) }
      catch { group.volatile=true; warn('No se pudo guardar el lote de fallidos. Disponible solo en memoria.') }
    }
    groups.set(group.id,{group,encoded,size})
    let bytes=0, count=0
    for (const [id,item] of [...groups].reverse()) {
      bytes+=item.size
      if (++count>50 || bytes>maxBytes) groups.delete(id)
    }
  }
  return {
    restore(records) {
      for (const encoded of records ?? []) {
        try { add(open(encoded),encoded) }
        catch { warn('No se pudo recuperar un lote de fallidos. Revisa la clave local de CuyMan.') }
      }
    },
    serialize:removed=>[...groups.values()].filter(g=>g.group.flow!==removed).map(g=>g.encoded).filter(Boolean),
    summaries:()=>[...groups.values()].reverse().map(({group:g})=>({
      id:g.id,flow:g.flow,run:g.run,node:g.node,name:g.name,time:g.time,total:g.total,
      count:g.rows.length,positions:g.rows.slice(0,12).map(r=>r.position),volatile:g.volatile
    })),
    removeFlow(id) {
      for (const [key,{group}] of groups) if (group.flow===id) groups.delete(key)
    },
    begin(flow,run,groupId) {
      const replay=groups.get(groupId)?.group
      if (groupId!==undefined) {
        if (!replay || replay.flow!==flow.id) throw new Error('Este lote de fallidos ya no está disponible.')
        const node=flow.nodes.find(n=>n.id===replay.node)
        if (!node?.forEach || fingerprint(node)!==replay.signature) throw new Error('El destino o sus variables cambiaron. Restaura la configuración original antes de repetir.')
        if (replay.rows.length>(node.forEach.limit ?? defaultLoopLimit)) throw new Error('Los fallidos superan el máximo de elementos del paso.')
        groups.delete(groupId)
      }
      const pending=new Map(), recovered=new Set()
      let bytes=0
      return {
        replay,
        onItem(node,row,previous,total,ok) {
          if (replay) {
            if (ok) recovered.add(row.position)
            return
          }
          if (ok || !row.vars) return
          if (!pending.has(node.id)) {
            pending.set(node.id,{id:randomUUID(),flow:flow.id,node:node.id,name:node.name,run,time:Date.now(),
              signature:fingerprint(node),total,volatile:flow.nodes.some(n=>n.recordBody===false),
              previous:node.type==='bash'?previous:undefined,rows:[]})
          }
          const group=pending.get(node.id)
          bytes+=Buffer.byteLength(JSON.stringify(row))
          if (bytes<=maxBytes) group.rows.push(row)
          else {
            group.overflow=true
            warn('No se pudo conservar el lote de fallidos completo. Supera 24 MiB.')
          }
        },
        finish() {
          if (replay) {
            // Un identificador nuevo impide repetir una selección que ya cambió.
            add({...replay,id:randomUUID(),rows:replay.rows.filter(r=>!recovered.has(r.position))})
          }
          for (const group of pending.values()) {
            if (group.overflow) continue
            group.rows.sort((a,b)=>a.position-b.position)
            add(group)
          }
        }
      }
    }
  }
}
