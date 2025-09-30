import { Module } from '@nestjs/common';
import { TasksService } from './tasks.service';
import { TasksController } from './tasks.controller';
import { TaskQueryBuilderService } from './services/task-query-builder.service';


@Module({
  controllers: [TasksController],
  providers: [TasksService, TaskQueryBuilderService],
  exports: [TasksService, TaskQueryBuilderService],
})
export class TasksModule {}
