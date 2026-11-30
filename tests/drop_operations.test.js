const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const Drops=require('../classes/Drops')
const Staff=require('../classes/DropStaff')
const uri=process.env.STAFF_TEST_MONGO

test('doble creación, cambio de cupo con reclamo y conservación del historial',{skip:!uri},async t=>{
    assert.match(uri,/^mongodb:\/\/127\.0\.0\.1:\d+\/?$/)
    const mongoose=require('mongoose'),dbName='drops_qa_'+randomUUID().replaceAll('-','')
    const con=await mongoose.createConnection(uri,{dbName}).asPromise()
    t.after(async()=>{if(con.name===dbName)await con.dropDatabase();await con.close()})
    const store=con.db.collection('servers'),guild=Drops.MAIN_GUILD_ID,actor='111111111'
    await store.insertOne({_id:guild,drops:{}})
    const client={db:{model:{collection:store},fetch:(id,fields)=>({exec:()=>store.findOne({_id:id},{projection:Object.fromEntries(fields.map(k=>[k,1]))})}),
        update:(id,update)=>({exec:()=>store.updateOne({_id:id},update)})}}
    const data={requestId:randomUUID(),name:'Jornada',durationMin:120,maxClaims:3,reward:{kind:'xp',amount:10}}
    const [a,b]=await Promise.all([1,2].map(()=>Drops.manageDrop(client,guild,actor,'POST','',data)))
    assert.equal(a.ok,true);assert.equal(a.code,b.code)
    assert.equal(Object.keys((await store.findOne({_id:guild})).drops).length,1)
    const code=a.code,patch=(body)=>Drops.manageDrop(client,guild,actor,'PATCH',code,{requestId:randomUUID(),revision:0,name:'Final',maxClaims:1,...body})
    assert.equal((await Drops.claimDrop(client,guild,code,'100000001')).ok,true)
    const [edit,claim]=await Promise.all([patch({}),Drops.claimDrop(client,guild,code,'100000002')])
    const item=(await store.findOne({_id:guild})).drops[code]
    assert.ok(item.claims.length<=item.maxClaims)
    assert.ok(edit.ok || claim.ok)
    assert.equal((await patch({revision:item.revision||0,maxClaims:3,reward:{kind:'xp',amount:90}})).status,409)
    const remove=(confirm)=>Drops.manageDrop(client,guild,actor,'DELETE',code,{revision:item.revision||0,requestId:randomUUID(),confirm})
    assert.equal((await remove(false)).status,400);assert.equal((await remove(true)).ok,true)
    const final=await store.findOne({_id:guild});assert.equal(final.drops[code],undefined);assert.deepEqual(final.dropHistory[code].claims,item.claims)
})
test('mostrar es privado y no presenta reservas ni enlace público a un moderador',async t=>{
    const oldKey=process.env.INTERNAL_API_KEY,oldFlag=process.env.STAFF_DROP_POLICY_ENABLED
    process.env.INTERNAL_API_KEY='ensayo';process.env.STAFF_DROP_POLICY_ENABLED='1'
    t.after(()=>{for(const [k,v] of [['INTERNAL_API_KEY',oldKey],['STAFF_DROP_POLICY_ENABLED',oldFlag]])if(v===undefined)delete process.env[k];else process.env[k]=v})
    t.mock.method(globalThis,'fetch',async()=>Response.json({allowed:true,canManageDrops:false}))
    const cmd=require('../commands/slash/drops'),sent=[],defers=[]
    const int={guild:{id:Drops.MAIN_GUILD_ID},user:{id:'123456789'},options:{getSubcommand:()=>'mostrar'},deferReply:async o=>defers.push(o),editReply:async msg=>sent.push(msg),fetchReply:async()=>null}
    const client={db:{fetch:()=>({exec:async()=>({drops:{EXAMPLE2:{name:'Jornada',maxClaims:3,amount:50,expiresAt:Date.now()+10000,allow:[{id:'secret-reserva'}]}}})})}}
    await cmd.run(client,int,{fetchSettings:async()=>({settings:{enabled:true}}),canManageServer:()=>false,commafy:String})
    assert.deepEqual(defers,[{ephemeral:true}]);const out=JSON.stringify(sent);assert.match(out,/panel.tscommunity.es/);assert.doesNotMatch(out,/secret-reserva|drops\.tscomunity|drop:del/)
    const denied=[];assert.equal(await Staff.guard({...int,reply:async o=>denied.push(o)}),false);assert.equal(denied[0].ephemeral,true)
})

test('instalación y reversión cambian únicamente el comando drops del servidor TS',async t=>{
    const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path')
    const {syncCommand}=require('../scripts/staff-drops-command')
    const work=await fs.mkdtemp(path.join(os.tmpdir(),'staff-drops-'))
    t.after(()=>fs.rm(work,{recursive:true,force:true}))
    const previous=process.env.STAFF_DROP_POLICY_ENABLED
    process.env.STAFF_DROP_POLICY_ENABLED='1'
    t.after(()=>{if(previous===undefined) delete process.env.STAFF_DROP_POLICY_ENABLED; else process.env.STAFF_DROP_POLICY_ENABLED=previous})
    for(const before of [null,{id:'22',name:'drops',type:1,description:'Anterior',options:[],default_member_permissions:'32'}]){
        let commands=[{id:'11',name:'otro',type:1},...(before?[before]:[])]
        const rest={
            get:async route=>{assert.ok(route.includes('/guilds/'+Drops.MAIN_GUILD_ID+'/commands'));return commands},
            post:async (route,{body})=>{
                assert.equal(body.default_member_permissions,null)
                assert.equal(body.options.some(option=>option.name==='permisos'),false)
                assert.ok(body.options.some(option=>option.name==='mostrar'))
                const installed={...body,id:before?.id||'33',type:1}
                commands=[commands[0],installed];return installed
            },
            patch:async (route,{body})=>{assert.ok(route.endsWith('/22'));commands[1]={...body,id:'22'}},
            delete:async route=>{assert.ok(route.endsWith('/33'));commands=commands.slice(0,1)}
        }
        const file=path.join(work,before?'anterior.json':'nuevo.json')
        await syncCommand(rest,'44','status')
        await syncCommand(rest,'44','install',file)
        await syncCommand(rest,'44','install',file)
        await syncCommand(rest,'44','restore',file)
        assert.deepEqual(commands,[{id:'11',name:'otro',type:1},...(before?[before]:[])])
    }
})
