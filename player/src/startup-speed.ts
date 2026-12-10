// Compare consecutive periods of torrent demand. Each period is weighted by elapsed time.
export class StartupSpeed {
  private last?: {time:number, bytes:number, requesting:boolean};
  private warmup = 0;
  private elapsed = 0;
  private bytes = 0;
  private periods:{bytes:number,elapsed:number}[] = [];

  sample(time:number, bytes:number|undefined, requesting:boolean) {
    const previous=this.last;
    this.last=bytes===undefined ? undefined : {time,bytes,requesting};
    if(!previous || bytes===undefined || !previous.requesting || !requesting)return;
    const dt=time-previous.time, received=bytes-previous.bytes;
    if(dt<=0 || dt>3000 || received<0)return;
    // Start the clock after the first incoming data. Allow peers to ramp up.
    if(this.warmup<3000){
      if(received>0 || this.warmup>0)this.warmup+=dt;
      return;
    }
    this.elapsed+=dt;
    this.bytes+=received;
    if(this.elapsed>=4000){
      this.periods.push({bytes:this.bytes,elapsed:this.elapsed});
      if(this.periods.length>2)this.periods.shift();
      this.elapsed=0;
      this.bytes=0;
    }
  }

  estimate(size:number, durationMs:number) {
    if(this.periods.length<2 || !(size>0 && durationMs>0))return null;
    const required=size*1000/durationMs;
    const [a,b]=this.periods;
    const measured=(a.bytes+b.bytes)*1000/(a.elapsed+b.elapsed);
    return {required,measured,slow:this.periods.every(p=>p.bytes*1000/p.elapsed<0.9*required)};
  }
}
export type SpeedEstimate = ReturnType<StartupSpeed["estimate"]>;
