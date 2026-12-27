import {useEffect,useRef,useState} from 'react';
import Welcome from './Welcome';
import Workspace from './Workspace';
export default function App(){
  const [token,setToken]=useState(()=>sessionStorage.getItem('t')||'');
  const save=t=>{t?sessionStorage.setItem('t',t):sessionStorage.removeItem('t');setToken(t)};
  return token?<Workspace key={token} token={token} logout={()=>save('')}/>:<Welcome onToken={save}/>;
}
