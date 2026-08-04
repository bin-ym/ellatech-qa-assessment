import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

@Injectable()
export class AppService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  getHello(): string {
    return 'Hello World!';
  }

  async checkHealth(): Promise<{
    status: 'ok' | 'error';
    uptime: number;
    database: 'connected' | 'disconnected';
    timestamp: string;
  }> {
    let database: 'connected' | 'disconnected' = 'disconnected';

    try {
      await this.dataSource.query('SELECT 1');
      database = 'connected';
    } catch {
      database = 'disconnected';
    }

    return {
      status: database === 'connected' ? 'ok' : 'error',
      uptime: process.uptime(),
      database,
      timestamp: new Date().toISOString(),
    };
  }
}