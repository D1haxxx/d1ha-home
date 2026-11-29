// Run the app against the PostgreSQL engine compiled to WebAssembly during tests.
import pg from 'pg';
import {PGlite} from '@electric-sql/pglite';
pg.Pool=class {
  constructor(){this.db=new PGlite();}
  async query(text,params=[]){
    if(text.startsWith('CREATE TABLE')){await this.db.exec(text);return {rows:[],rowCount:0};}
    const result=await this.db.query(text,params);return {...result,rowCount:result.affectedRows??result.rows.length};
  }
  end(){return this.db.close();}
};
